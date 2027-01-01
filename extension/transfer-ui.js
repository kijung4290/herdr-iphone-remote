/* 옮기기 탭: 이 기기로 받기, 이 기기에서 보내기, 글 주고받기 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const SHARE_LIMIT = 100 * 1024 * 1024; // 공유는 파일을 통째로 메모리에 올리므로 작은 것만
  const SHARE_COUNT = 30;
  // 종류를 알려 줘야 아이폰 공유 창에 '이미지 저장' 같은 항목이 나온다
  const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', mp4: 'video/mp4', mov: 'video/quicktime',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', pdf: 'application/pdf', txt: 'text/plain', md: 'text/plain', csv: 'text/csv', html: 'text/html', zip: 'application/zip' };
  const touch = window.matchMedia('(pointer: coarse)').matches;
  let root = '';
  let current = '';
  let items = [];
  const chosen = new Set(); // 고른 항목의 키(경로, PC에서 보낸 것은 번호)
  let listSeq = 0;
  let shareFiles = null;
  let outboxCount = 0;
  let canTrash = false; // 이 목록의 파일을 PC 휴지통으로 보낼 수 있는지
  let unseen = false; // 아직 열어 보지 않은 'PC에서 보냄' 항목이 있음

  function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function sizeText(bytes) {
    if (bytes === undefined) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++; }
    return (i && bytes < 10 ? bytes.toFixed(1) : Math.round(bytes)) + units[i];
  }
  async function api(path, options) {
    try {
      return await fetchT('/api/files/' + path, 60000, async res => {
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || '처리하지 못했습니다.');
        return data.result;
      }, options);
    } catch (e) {
      if (e.name === 'AbortError' || e instanceof TypeError || e instanceof SyntaxError) {
        throw new Error('응답을 받지 못했습니다. PC에서 처리 결과를 확인해 주세요.');
      }
      throw e;
    }
  }
  function query(path, from = root) { return '?root=' + encodeURIComponent(from) + '&path=' + encodeURIComponent(path); }
  function postJson(path, body) { return api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); }
  function keyOf(item) { return item.id || (current ? current + '/' + item.name : item.name); }
  function status(text, bad) { const s = $('tfStatus'); s.textContent = text; s.classList.toggle('bad', !!bad); }

  function hidePick() { $('tfPick').hidden = true; shareFiles = null; }

  async function open(path, from = root) {
    const seq = ++listSeq;
    hidePick();
    try {
      // 새 목록을 받기 전에는 화면의 항목과 그 항목이 속한 폴더를 함께 유지한다.
      const data = await api('list' + query(path, from));
      if (seq !== listSeq) return; // 늦게 온 이전 폴더 응답은 버린다
      root = data.root;
      current = data.path;
      items = data.items;
      if (root === 'outbox') unseen = false;
      chosen.clear();
      // PC에서 보낸 것은 이미 고른 것이므로 전부 선택해 바로 받게 한다
      if (root === 'outbox') items.forEach(i => { if (!i.blocked) chosen.add(keyOf(i)); });
      render(data);
    } catch (e) { if (seq === listSeq) status(e.message, true); }
  }

  function render(data) {
    $('tfRoots').replaceChildren(...data.roots.map(r => {
      const b = node('button', 'chip' + (r.id === root ? ' on' : ''), r.name + (r.count ? ' ' + r.count : ''));
      b.type = 'button';
      b.setAttribute('aria-pressed', String(r.id === root));
      b.onclick = () => open('', r.id);
      return b;
    }));
    const here = data.roots.find(r => r.id === root);
    const inOutbox = root === 'outbox';
    const inReceived = root === 'received'; // 받은 기록만 있어 안으로 들어가거나 폴더째 받을 수 없다
    $('tfPath').textContent = (here ? here.name : '') + (current ? ' / ' + current.split('/').join(' / ') : '');
    $('tfTap').hidden = !inOutbox;
    $('tfUp').hidden = inOutbox || inReceived;
    $('tfUp').disabled = !current;
    $('tfFolder').hidden = inOutbox || inReceived;
    canTrash = !!data.canTrash;
    $('tfDelete').hidden = !(inOutbox || inReceived) || !items.length;
    const list = $('tfList');
    list.replaceChildren(...items.map(item => {
      const key = keyOf(item);
      const row = node('div', 'tf-row');
      const label = node('label', 'tf-check');
      const box = node('input');
      box.type = 'checkbox';
      box.checked = chosen.has(key);
      box.disabled = !!item.blocked && !item.id; // 보낼 수 없는 것도 기록에서 지울 수는 있게 한다
      box.setAttribute('aria-label', item.name + ' 선택');
      box.onchange = () => { if (box.checked) chosen.add(key); else chosen.delete(key); updateBar(); };
      label.append(box);
      const main = node('button', 'tf-open');
      main.type = 'button';
      main.disabled = box.disabled;
      main.classList.toggle('dim', !!item.blocked);
      const canEnter = item.dir && !inOutbox && !inReceived;
      main.append(node('span', 'tf-icon', item.dir ? '📁' : '📄'), node('span', 'tf-name', item.name),
        node('span', 'tf-size', item.blocked ? '보낼 수 없음 · ' + item.blocked : canEnter ? '›' : (item.dir ? '폴더' : sizeText(item.size)) + (item.at ? ' · ' + agoText(item.at) : '')));
      // 폴더 이름은 들어가기, 파일 이름은 선택
      main.onclick = () => { if (canEnter) open(key); else box.click(); };
      row.append(label, main);
      return row;
    }));
    if (!items.length) list.append(node('p', 'tf-empty', inOutbox ? '위 버튼을 켜고 모니터 화면의 파일을 누르거나, PC에서 파일을 고르고 Shift+오른쪽 클릭 → 아이폰·노트북으로 옮기기를 누르면 여기에 나옵니다.' : inReceived ? '다른 기기에서 이 PC로 보낸 파일이 여기에 나옵니다.' : '보낼 수 있는 파일이 없습니다.'));
    const notes = [];
    if (data.truncated) notes.push('항목이 많아 1,000개만 표시합니다.');
    if (data.hidden) notes.push('키 파일·.git 등 ' + data.hidden + '개는 숨겼습니다.');
    if (inOutbox && items.length) notes.push('하루가 지나면 목록에서 사라집니다. 원본은 PC에 그대로 있습니다.');
    status(notes.join(' '));
    updateBar();
  }

  function updateBar() {
    ++listSeq; // 확인 중이던 이전 선택의 응답은 버린다
    hidePick();
    const able = items.filter(i => !i.blocked || i.id);
    const picked = able.filter(i => chosen.has(keyOf(i)));
    const folders = picked.filter(i => i.dir).length;
    const bytes = picked.reduce((sum, i) => sum + (i.size || 0), 0);
    $('tfAll').checked = able.length > 0 && picked.length === able.length;
    $('tfAll').indeterminate = picked.length > 0 && picked.length < able.length;
    $('tfAll').disabled = !able.length;
    $('tfCount').textContent = picked.length
      ? picked.length + '개 선택' + (picked.length > folders ? ' · ' + sizeText(bytes) : '') + (folders ? ' (폴더 ' + folders + '개' + (picked.length > folders ? ' 별도' : '') + ')' : '')
      : '전체 선택';
    $('tfGet').disabled = !picked.some(i => !i.blocked);
    $('tfDelete').disabled = !picked.length;
  }

  // 먼저 이름과 크기를 확인하고 받는다. 오류가 다운로드 화면 대신 여기에 나온다.
  async function prepare(paths, plainFiles) {
    const seq = ++listSeq;
    hidePick();
    status('크기를 확인하고 있습니다…');
    try {
      const info = await postJson('prepare', { root, paths });
      if (seq !== listSeq) return;
      status('');
      const url = '/api/files/download?bundle=' + encodeURIComponent(info.id);
      $('tfPickName').textContent = info.name;
      $('tfPickMeta').textContent = (info.zip ? '파일 ' + info.files.toLocaleString() + '개 · 압축 전 ' : '') + sizeText(info.bytes) +
        (info.skipped ? ' · 키 파일 등 ' + info.skipped + '개 제외' : '');
      const link = $('tfDownload');
      link.href = url;
      link.download = info.name;
      link.textContent = info.zip ? 'ZIP으로 내려받기' : '내려받기';
      // 폴더 없이 파일만 골랐으면 압축하지 않고 낱개로 공유한다 (사진은 바로 사진 앱에 저장할 수 있다)
      const single = plainFiles && plainFiles.length <= SHARE_COUNT;
      const sources = single ? plainFiles.map(f => ({ name: f.name, url: '/api/files/download' + query(keyOf(f)) })) : [{ name: info.name, url }];
      const share = $('tfShare');
      share.hidden = !(touch && info.bytes <= SHARE_LIMIT && canShare(sources));
      share.textContent = shareLabel(sources);
      share.disabled = false;
      share.onclick = () => shareIt(sources, seq);
      $('tfPick').hidden = false;
      $('tfPick').scrollIntoView({ block: 'nearest' });
      if (!touch) link.click(); // 노트북은 한 번 더 누르지 않고 바로 받는다
    } catch (e) { if (seq === listSeq) status(e.message, true); }
  }

  function toFile(parts, name) { return new File(parts, name, { type: TYPES[name.split('.').pop().toLowerCase()] || 'application/octet-stream' }); }
  function canShare(sources) {
    try { return !!navigator.canShare && navigator.canShare({ files: sources.map(s => toFile(['x'], s.name)) }); } catch (_) { return false; }
  }
  function shareLabel(sources) { return sources.length > 1 ? sources.length + '개 낱개로 저장·공유' : '저장·공유'; }

  // 사파리는 누른 직후에만 공유 창을 허용한다. 받는 사이 시간이 지났으면 한 번 더 누르게 한다.
  async function shareIt(sources, seq) {
    const share = $('tfShare');
    try {
      if (!shareFiles) {
        share.disabled = true;
        const files = [];
        for (const s of sources) {
          share.textContent = '가져오는 중… ' + (sources.length > 1 ? (files.length + 1) + '/' + sources.length : '');
          const res = await fetch(s.url);
          if (!res.ok) throw new Error(s.name + ': 가져오지 못했습니다.');
          const blob = await res.blob();
          if (seq !== listSeq) return;
          files.push(toFile([blob], s.name));
        }
        shareFiles = files;
      }
      share.disabled = false;
      share.textContent = shareLabel(sources);
      await navigator.share({ files: shareFiles });
    } catch (e) {
      if (seq !== listSeq) return;
      share.disabled = false;
      if (e.name === 'NotAllowedError' && shareFiles) { share.textContent = '준비됨 · 한 번 더 누르세요'; return; }
      share.textContent = shareLabel(sources);
      if (e.name !== 'AbortError') status(e.message, true);
    }
  }

  // ---- 이 기기에서 보내기 ----
  function setDirection(dir) {
    $('tfDirection').querySelectorAll('button').forEach(b => {
      const on = b.dataset.v === dir;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $('tfIn').hidden = dir !== 'in';
    $('tfOut').hidden = dir !== 'out';
    $('tfClip').hidden = dir !== 'clip';
    if (dir === 'clip') ClipUI.load();
    if (dir === 'out' && !sending) loadDest();
  }
  // ---- 저장할 곳 ----
  let destTimer = null;
  function showDest(data) {
    const select = $('tfDest');
    const options = data.options.map(o => new Option(o.name, o.id));
    if (data.canPick) options.push(new Option('PC에서 다른 폴더 고르기…', 'pick'));
    select.replaceChildren(...options);
    select.value = data.current.id;
    $('tfDestPath').textContent = data.current.dir;
    $('tfDestPath').classList.remove('bad');
  }
  async function loadDest() {
    try { showDest(await api('dest')); } catch (e) { $('tfDestPath').textContent = e.message; $('tfDestPath').classList.add('bad'); }
  }
  // PC에서 폴더를 고르는 동안 1분까지 바뀌었는지 살핀다
  function waitForPick(before, left) {
    clearTimeout(destTimer);
    if (!left || $('tfOut').hidden) return;
    destTimer = setTimeout(async () => {
      try {
        const data = await api('dest');
        if (data.current.dir !== before) { showDest(data); showToast('저장할 곳을 바꿨습니다'); return; }
      } catch (_) {}
      waitForPick(before, left - 1);
    }, 2000);
  }
  $('tfDest').onchange = async () => {
    try {
      const data = await postJson('dest', { id: $('tfDest').value });
      showDest(data);
      if (data.picking) {
        $('tfDestPath').textContent = 'PC 화면에 뜬 창에서 폴더를 골라 주세요. 지금은 ' + data.current.name + '에 저장됩니다.';
        waitForPick(data.current.dir, 30);
      } else { clearTimeout(destTimer); showToast(data.current.name + '에 저장합니다'); }
    } catch (e) { await loadDest(); sendStatus(e.message, true); }
  };

  function sendStatus(text, bad) { const s = $('tfSendStatus'); s.textContent = text; s.classList.toggle('bad', !!bad); }

  function uploadOne(file, folder, dir, onProgress, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) { reject(new Error('전송 중지')); return; }
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/files/upload?name=' + encodeURIComponent(file.name) + (folder ? '&folder=' + encodeURIComponent(folder) + '&dir=' + encodeURIComponent(dir) : ''));
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      // 큰 파일도 진척이 있는 동안은 계속 보낸다. 네트워크가 멎은 시간만 잰다.
      const abort = () => xhr.abort();
      let timer;
      function watch() { clearTimeout(timer); timer = setTimeout(abort, 90000); }
      xhr.upload.onprogress = e => { watch(); onProgress(e.loaded); };
      xhr.onloadend = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); };
      xhr.onabort = () => reject(new Error('전송이 멈췄습니다. 보낸 파일 목록을 확인해 주세요.'));
      xhr.onload = () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText); } catch (_) {}
        if (xhr.status === 200 && data.ok) resolve(data.result); else reject(new Error(data.error || '올리지 못했습니다.'));
      };
      xhr.onerror = () => reject(new Error('전송이 끊겼습니다. 보낸 파일 목록을 확인해 주세요.'));
      signal.addEventListener('abort', abort, { once: true });
      watch();
      xhr.send(file);
    });
  }

  let sending = false;
  // list: [{ file, dir }] — dir은 폴더째 보낼 때 '맨위폴더/하위' 경로
  async function sendAll(list) {
    if (!list.length) { sendStatus('보낼 파일이 없습니다.', true); return; }
    if (sending) { sendStatus('앞의 전송이 끝난 뒤 다시 보내 주세요.', true); return; }
    sending = true;
    const controller = new AbortController(), signal = controller.signal;
    const cancel = $('tfCancel');
    cancel.hidden = false;
    cancel.onclick = () => controller.abort();
    window.transferBusy = true;
    keepAwake('upload', true);
    $('tfDest').disabled = $('tfRelay').disabled = $('tfUpload').disabled = $('tfUploadDir').disabled = true;
    const relay = $('tfRelay').checked;
    const total = list.reduce((n, i) => n + i.file.size, 0);
    const bar = $('tfProgress');
    const tops = new Map(); // 고른 폴더 이름 → PC에 만든 폴더 번호
    const made = [];
    let done = 0, sent = 0;
    bar.value = 0;
    bar.hidden = false;
    const show = loaded => {
      bar.value = total ? Math.min(1, (sent + loaded) / total) : 0;
      sendStatus('보내는 중 ' + (done + 1) + '/' + list.length + ' · ' + sizeText(Math.min(total, sent + loaded)) + ' / ' + sizeText(total));
    };
    try {
      for (const { file, dir } of list) {
        show(0);
        const parts = dir ? dir.split('/') : [];
        if (dir) {
          if (!tops.has(parts[0])) {
            const id = (await api('folder?name=' + encodeURIComponent(parts[0]), { method: 'POST', signal })).id;
            tops.set(parts[0], id);
            made.push(id);
          }
        }
        const saved = await uploadOne(file, dir ? tops.get(parts[0]) : '', parts.slice(1).join('/'), show, signal);
        if (!dir) made.push(saved.id);
        sent += file.size;
        done++;
      }
      sendStatus(done + '개를 PC에 저장했습니다: ' + $('tfDestPath').textContent);
    } catch (e) {
      const at = list[done];
      sendStatus((done ? done + '개는 저장했습니다. ' : '') + (signal.aborted
        ? '전송을 중지했습니다. 마지막 파일은 보낸 파일 목록에서 확인하세요.'
        : (at ? at.file.name + ' · ' : '') + e.message), true);
    } finally {
      cancel.hidden = true;
      cancel.onclick = null;
    }
    // 도중에 끊긴 폴더는 온전하지 않으므로 전부 보냈을 때만 다른 기기에 전달한다
    if (relay && done === list.length) {
      try {
        let from = '';
        try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription(); from = sub ? sub.endpoint : ''; } catch (_) {}
        if (made.length > 1000) throw new Error('한 번에 1,000개까지만 전달할 수 있어요. PC에서 나누어 보내 주세요.');
        await postJson('share', { ids: made, from });
        sendStatus(done + '개를 PC에 저장하고 다른 기기에도 보냈습니다. 받는 기기의 옮기기 탭에서 받으세요.');
      } catch (e) { sendStatus('PC에는 저장했지만 다른 기기에 전달하지 못했습니다: ' + e.message, true); }
    }
    bar.hidden = true;
    $('tfDest').disabled = $('tfRelay').disabled = $('tfUpload').disabled = $('tfUploadDir').disabled = false;
    sending = false;
    window.transferBusy = false;
    keepAwake('upload', false);
    if (root === 'received') open('');
  }

  // .git·node_modules는 파일 수만 많고 옮길 필요가 없다
  function wanted(dir) { return !dir.split('/').some(p => p === '.git' || p === 'node_modules'); }

  $('tfDirection').querySelectorAll('button').forEach(b => { b.onclick = () => setDirection(b.dataset.v); });
  $('tfUpload').onclick = () => $('tfFile').click();
  $('tfUploadDir').onclick = () => $('tfDir').click();
  $('tfUploadDir').hidden = touch || !('webkitdirectory' in $('tfDir'));
  $('tfDropHint').hidden = touch;
  $('tfFile').onchange = () => {
    const files = Array.from($('tfFile').files);
    $('tfFile').value = '';
    if (files.length) sendAll(files.map(file => ({ file, dir: '' })));
  };
  $('tfDir').onchange = () => {
    const files = Array.from($('tfDir').files);
    $('tfDir').value = '';
    sendAll(files.map(file => ({ file, dir: file.webkitRelativePath.split('/').slice(0, -1).join('/') })).filter(i => wanted(i.dir)));
  };

  // 끌어다 놓은 폴더는 안쪽까지 직접 훑어야 한다
  async function readEntry(entry, dir, out) {
    if (entry.isFile) {
      out.push({ file: await new Promise((ok, no) => entry.file(ok, no)), dir });
    } else if (entry.isDirectory && wanted(entry.name)) {
      const reader = entry.createReader();
      for (;;) { // 한 번에 100개씩만 준다
        const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
        if (!batch.length) break;
        for (const child of batch) await readEntry(child, dir ? dir + '/' + entry.name : entry.name, out);
      }
    }
  }
  const hasFiles = e => e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
  function showSend() { setMenuTab('send'); setDirection('out'); }
  document.addEventListener('dragover', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (!document.body.classList.contains('tf-dropping')) { document.body.classList.add('tf-dropping'); showSend(); }
  });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('tf-dropping'); });
  document.addEventListener('drop', async e => {
    document.body.classList.remove('tf-dropping');
    if (!hasFiles(e)) return;
    e.preventDefault(); // 안 막으면 브라우저가 파일을 열면서 원격 화면이 사라진다
    showSend();
    const entries = Array.from(e.dataTransfer.items).map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    const files = Array.from(e.dataTransfer.files);
    const out = [];
    try {
      if (entries.length) for (const entry of entries) await readEntry(entry, '', out);
      else files.forEach(file => out.push({ file, dir: '' }));
    } catch (_) { sendStatus('끌어다 놓은 항목을 읽지 못했습니다. 버튼으로 골라 주세요.', true); return; }
    sendAll(out);
  });
  // 보내기 화면을 보고 있을 때만 붙여넣은 파일·캡처를 보낸다
  document.addEventListener('paste', e => {
    if (e.defaultPrevented || e.target === $('promptInput') || window.liveControlOpen) return;
    const files = e.clipboardData ? Array.from(e.clipboardData.files) : [];
    if (!files.length || $('tfOut').hidden || !$('pane-send').classList.contains('on')) return;
    e.preventDefault();
    sendAll(files.map(file => ({ file, dir: '' })));
  });

  $('tfUp').onclick = () => open(current.split('/').slice(0, -1).join('/'));
  $('tfReload').onclick = () => open(current);
  $('tfFolder').onclick = () => prepare([current]);
  $('tfGet').onclick = () => {
    const picked = items.filter(i => !i.blocked && chosen.has(keyOf(i)));
    prepare(picked.map(keyOf), picked.some(i => i.dir) ? null : picked);
  };
  $('tfAll').onchange = () => {
    const on = $('tfAll').checked;
    chosen.clear();
    if (on) items.forEach(i => { if (!i.blocked || i.id) chosen.add(keyOf(i)); });
    $('tfList').querySelectorAll('input').forEach(box => { if (!box.disabled) box.checked = on; });
    updateBar();
  };
  // 주고받은 파일 지우기: 무엇이 지워지는지 고르게 하고, PC 파일은 휴지통으로만 보낸다
  function askDelete() {
    const from = root;
    const picked = items.filter(i => chosen.has(keyOf(i)));
    if (!picked.length) return;
    const sheet = $('sheetBody'), title = node('h2', '', (picked.length === 1 ? picked[0].name : picked[0].name + ' 외 ' + (picked.length - 1) + '개') + ' 지우기');
    title.id = 'sheetTitle';
    const choice = (id, text, cls, run) => { const b = node('button', 'big-btn' + cls, text); b.type = 'button'; b.id = id; b.onclick = run; return b; };
    const run = async trash => {
      closeNotifySheet();
      try {
        const r = await postJson('remove', { root: from, ids: picked.map(i => i.id), trash });
        if (from === 'outbox') { outboxCount = Math.max(0, outboxCount - r.removed); showCount(); }
        if (from === root) await open('');
        if (r.failed.length) status('지우지 못했습니다(사용 중이거나 휴지통이 없는 드라이브): ' + r.failed.join(', '), true);
        else showToast(r.removed + (trash ? '개를 PC 휴지통으로 보냈습니다.' : '개를 목록에서 지웠습니다.'));
      } catch (e) { status(e.message, true); }
    };
    sheet.replaceChildren(title, node('p', '', canTrash ? '목록에서만 지우면 PC에 저장된 파일은 그대로 남습니다. PC 파일도 지우면 휴지통으로 가므로 PC에서 되살릴 수 있습니다.' : '목록에서만 지웁니다. PC에 있는 원본은 그대로 남습니다.'));
    if (canTrash) sheet.append(choice('tfRemoveFile', 'PC 파일도 지우기 (휴지통)', ' danger', () => run(true)));
    sheet.append(choice('tfRemoveList', '목록에서만 지우기', canTrash ? ' plain' : '', () => run(false)), choice('tfRemoveCancel', '취소', ' plain', closeNotifySheet));
    showRemoteSheet($('tfRemoveCancel'));
  }
  $('tfDelete').onclick = askDelete;
  // 보내기 화면에서 이 기기 등이 PC로 보낸 파일 목록을 연다
  $('tfSent').onclick = () => { setDirection('in'); open('', 'received'); $('tfDirection').scrollIntoView({ block: 'nearest' }); };

  function textStatus(text, bad) { const s = $('tfTextStatus'); s.textContent = text; s.classList.toggle('bad', !!bad); }
  $('tfTextGet').onclick = async () => {
    const original = $('tfText').value;
    $('tfTextGet').disabled = true;
    try {
      const { text } = await api('clipboard');
      if (!text) { textStatus('PC 클립보드에 글이 없습니다.', true); return; }
      if ($('tfText').value !== original) { textStatus('가져오는 동안 작성한 글을 그대로 뒀어요.'); return; }
      $('tfText').value = text;
      textStatus('PC에서 가져왔습니다. [이 기기에 복사]를 누르세요.');
    } catch (e) { textStatus(e.message, true); }
    finally { $('tfTextGet').disabled = false; }
  };
  $('tfTextCopy').onclick = async () => {
    const box = $('tfText');
    if (!box.value) { textStatus('복사할 글이 없습니다.', true); return; }
    try {
      await navigator.clipboard.writeText(box.value);
      textStatus('이 기기에 복사했습니다.');
    } catch (_) {
      box.focus(); box.select();
      textStatus('자동 복사가 막혔습니다. 선택된 글을 직접 복사해 주세요.', true);
    }
  };
  $('tfTextSend').onclick = async () => {
    if (!$('tfText').value) { textStatus('보낼 글을 입력하세요.', true); return; }
    try {
      await api('clipboard', { method: 'POST', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: $('tfText').value });
      textStatus('PC 클립보드에 넣었습니다. PC에서 Ctrl+V로 붙여넣으세요.');
    } catch (e) { textStatus(e.message, true); }
  };

  function showCount() { $('tfBadge').hidden = !outboxCount; $('tfBadge').textContent = outboxCount; }
  // 상태를 3초마다 읽을 때 함께 온다. 보고 있던 목록에 새 항목이 오면 다시 읽는다.
  window.setOutboxCount = n => {
    n = Number(n) || 0;
    if (n === outboxCount) return;
    const more = n > outboxCount;
    outboxCount = n;
    showCount();
    unseen = more;
    if (more && root === 'outbox' && $('pane-send').classList.contains('on')) open('');
  };

  // 탭을 처음 열거나 새로 온 것이 있을 때만 목록을 읽는다
  window.openTransferTab = () => {
    if (unseen) { setDirection('in'); open('', 'outbox'); } else if (!$('tfPath').textContent) open('');
  };
  function openOutbox() {
    setDirection('in');
    unseen = true;
    setMenuTab('send');
    scrollToRemoteTools($('mainMenuTabs'));
  }
  // 푸시 알림을 누르면 바로 받을 목록을 연다
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.open === '/#send') openOutbox(); });
  if (location.hash === '#send') { history.replaceState(null, '', '/'); openOutbox(); }
})();
