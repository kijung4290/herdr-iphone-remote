/* 옮기기 탭: 파일·폴더 내려받기, 기기의 파일 올리기, 글 주고받기 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const SHARE_LIMIT = 100 * 1024 * 1024; // 공유는 파일을 통째로 메모리에 올리므로 작은 것만
  let root = '';
  let current = '';
  let listSeq = 0;
  let shareFile = null;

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
    let res;
    try { res = await fetch('/api/files/' + path, options); } catch (_) { throw new Error('PC에 연결하지 못했습니다.'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || '처리하지 못했습니다.');
    return data.result;
  }
  function query(path) { return '?root=' + encodeURIComponent(root) + '&path=' + encodeURIComponent(path); }
  function status(text, bad) { const s = $('tfStatus'); s.textContent = text; s.classList.toggle('bad', !!bad); }

  async function open(path) {
    const seq = ++listSeq;
    $('tfPick').hidden = true;
    shareFile = null;
    try {
      const data = await api('list' + query(path));
      if (seq !== listSeq) return; // 늦게 온 이전 폴더 응답은 버린다
      root = data.root;
      current = data.path;
      render(data);
    } catch (e) { if (seq === listSeq) status(e.message, true); }
  }

  function render(data) {
    const chips = $('tfRoots');
    chips.replaceChildren(...data.roots.map(r => {
      const b = node('button', 'chip' + (r.id === root ? ' on' : ''), r.name);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(r.id === root));
      b.onclick = () => { root = r.id; open(''); };
      return b;
    }));
    const here = data.roots.find(r => r.id === root);
    $('tfPath').textContent = (here ? here.name : '') + (current ? ' / ' + current.split('/').join(' / ') : '');
    $('tfUp').disabled = !current;
    const list = $('tfList');
    list.replaceChildren(...data.items.map(item => {
      const path = current ? current + '/' + item.name : item.name;
      const b = node('button', 'row tf-row');
      b.type = 'button';
      b.append(node('span', 'tf-icon', item.dir ? '📁' : '📄'), node('span', 'tf-name', item.name), node('span', 'tf-size', item.dir ? '›' : sizeText(item.size)));
      b.onclick = () => item.dir ? open(path) : pick(path);
      return b;
    }));
    if (!data.items.length) list.append(node('p', 'tf-empty', '보낼 수 있는 파일이 없습니다.'));
    const notes = [];
    if (data.truncated) notes.push('항목이 많아 1,000개만 표시합니다.');
    if (data.hidden) notes.push('키 파일·.git 등 ' + data.hidden + '개는 숨겼습니다.');
    status(notes.join(' '));
  }

  // 먼저 이름과 크기를 확인하고 받는다. 오류가 다운로드 화면 대신 여기에 나온다.
  async function pick(path) {
    const seq = ++listSeq;
    shareFile = null;
    $('tfPick').hidden = true;
    status('크기를 확인하고 있습니다…');
    try {
      const info = await api('check' + query(path));
      if (seq !== listSeq) return;
      status('');
      const url = '/api/files/download' + query(path);
      $('tfPickName').textContent = info.name;
      $('tfPickMeta').textContent = (info.dir ? '파일 ' + info.files.toLocaleString() + '개 · 압축 전 ' : '') + sizeText(info.bytes) +
        (info.skipped ? ' · 키 파일 등 ' + info.skipped + '개 제외' : '');
      const link = $('tfDownload');
      link.href = url;
      link.download = info.name;
      const share = $('tfShare');
      const probe = window.File && new File(['x'], info.name, { type: info.dir ? 'application/zip' : 'application/octet-stream' });
      share.hidden = !(navigator.canShare && probe && navigator.canShare({ files: [probe] }) && info.bytes <= SHARE_LIMIT);
      share.textContent = '공유·파일 앱에 저장';
      share.disabled = false;
      share.onclick = () => shareIt(url, info, seq);
      $('tfPick').hidden = false;
      $('tfPick').scrollIntoView({ block: 'nearest' });
    } catch (e) { if (seq === listSeq) status(e.message, true); }
  }

  // 사파리는 누른 직후에만 공유 창을 허용한다. 받는 사이 시간이 지났으면 한 번 더 누르게 한다.
  async function shareIt(url, info, seq) {
    const share = $('tfShare');
    try {
      if (!shareFile) {
        share.disabled = true;
        share.textContent = '가져오는 중…';
        const res = await fetch(url);
        if (!res.ok) throw new Error('파일을 가져오지 못했습니다.');
        const blob = await res.blob();
        if (seq !== listSeq) return;
        shareFile = new File([blob], info.name, { type: info.dir ? 'application/zip' : 'application/octet-stream' });
      }
      share.disabled = false;
      share.textContent = '공유 창 열기';
      await navigator.share({ files: [shareFile] });
    } catch (e) {
      if (seq !== listSeq) return;
      share.disabled = false;
      if (e.name === 'NotAllowedError' && shareFile) { share.textContent = '준비됨 · 한 번 더 누르세요'; return; }
      share.textContent = '공유·파일 앱에 저장';
      if (e.name !== 'AbortError') status(e.message, true);
    }
  }

  function uploadOne(file, label) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/files/upload?name=' + encodeURIComponent(file.name));
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = e => { if (e.lengthComputable) status(label + ' ' + Math.floor(e.loaded / e.total * 100) + '%'); };
      xhr.onload = () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText); } catch (_) {}
        if (xhr.status === 200 && data.ok) resolve(data.result); else reject(new Error(data.error || '올리지 못했습니다.'));
      };
      xhr.onerror = () => reject(new Error('전송이 끊겼습니다. 화면을 켜 둔 채 다시 보내 주세요.'));
      xhr.send(file);
    });
  }

  $('tfUpload').onclick = () => $('tfFile').click();
  $('tfFile').onchange = async () => {
    const files = Array.from($('tfFile').files);
    $('tfFile').value = '';
    if (!files.length) return;
    $('tfUpload').disabled = true;
    let done = 0;
    let folder = '';
    try {
      for (const file of files) {
        folder = (await uploadOne(file, '보내는 중 (' + (done + 1) + '/' + files.length + ')')).folder;
        done++;
      }
      if (root === 'received') await open('');
      status(done + '개를 PC에 저장했습니다: ' + folder);
    } catch (e) {
      status((done ? done + '개는 저장했습니다. ' : '') + files[done].name + ': ' + e.message, true);
    } finally { $('tfUpload').disabled = false; }
  };

  $('tfUp').onclick = () => open(current.split('/').slice(0, -1).join('/'));
  $('tfReload').onclick = () => open(current);
  $('tfFolder').onclick = () => pick(current);

  function textStatus(text, bad) { const s = $('tfTextStatus'); s.textContent = text; s.classList.toggle('bad', !!bad); }
  $('tfTextGet').onclick = async () => {
    try {
      const { text } = await api('clipboard');
      if (!text) { textStatus('PC 클립보드에 글이 없습니다.', true); return; }
      $('tfText').value = text;
      textStatus('PC에서 가져왔습니다. [이 기기에 복사]를 누르세요.');
    } catch (e) { textStatus(e.message, true); }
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

  // 탭을 처음 열 때만 목록을 읽는다
  window.openTransferTab = () => { if (!$('tfPath').textContent) open(''); };
})();
