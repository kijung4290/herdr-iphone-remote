/* PC에서 복사한 글의 기록: 휴대폰에 복사, PC에 붙여넣기, 입력창에 넣기, 고정, 지우기 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const PREVIEW = 300;
  let data = null, version = 0, openId = '', loading = false;

  function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function button(text, run, cls) { const b = node('button', cls || 'clip-btn', text); b.type = 'button'; b.onclick = run; return b; }
  async function api(path, body) {
    try {
      return await fetchT('/api/clips' + path, 30000, async res => {
        const r = await res.json();
        if (!res.ok || !r.ok) throw new Error(r.error || '처리하지 못했습니다.');
        return r.result;
      }, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (e) {
      if (e.name === 'AbortError' || e instanceof TypeError || e instanceof SyntaxError) throw new Error('응답이 없어요. PC에서 처리 결과를 확인하세요.');
      throw e;
    }
  }
  const fullText = item => item.length <= PREVIEW ? item.text : api('/item?id=' + encodeURIComponent(item.id)).then(r => r.text);

  function apply(next) { data = next; version = next.version; render(); if (picker) fillPicker(); }
  async function change(path, body, done) {
    try { apply(await api(path, body)); if (done) showToast(done); } catch (e) { showToast(e.message); load(); }
  }
  async function load() {
    if (loading) return;
    loading = true;
    try { apply(await api('')); } catch (e) { if (!data) $('clipCard').replaceChildren(node('p', 'tf-status bad', e.message)); }
    loading = false;
  }

  function row(item) {
    const box = node('div', 'clip-item' + (item.id === openId ? ' open' : ''));
    const main = button('', () => { openId = openId === item.id ? '' : item.id; render(); }, 'clip-main');
    main.setAttribute('aria-expanded', String(item.id === openId));
    main.append(node('span', 'clip-text', item.text + (item.length > PREVIEW ? '…' : '')),
      node('span', 'clip-meta', (item.pinned ? '📌 고정 · ' : '') + agoText(item.at) + ' · ' + item.length.toLocaleString() + '자'));
    box.append(main);
    if (item.id !== openId) return box;
    const actions = node('div', 'clip-bar');
    actions.append(
      button('이 기기에 복사', async () => { try { await copyText(fullText(item)); showToast('이 기기에 복사했습니다.'); } catch (_) { showToast('복사하지 못했습니다. 글을 길게 눌러 복사해 주세요.'); } }, 'clip-btn primary'),
      button('PC에 붙여넣기', () => change('/use', { id: item.id, paste: true }, '마지막으로 누른 PC 창에 붙여넣었습니다.')),
      button('PC 클립보드로', () => change('/use', { id: item.id }, 'PC에서 Ctrl+V로 붙여넣으세요.')),
      button('입력창에 넣기', async () => {
        const target = promptDrafts.active;
        try {
          const here = insertPrompt(await fullText(item), target, true);
          showToast(here ? '아래 입력창에 넣었습니다.' : '처음 선택한 곳의 초안에 넣었어요.');
        } catch (e) { showToast(e.message); }
      }),
      button(item.pinned ? '고정 풀기' : '📌 고정', () => change('/pin', { id: item.id, on: !item.pinned })),
      button('지우기', () => change('/remove', { ids: [item.id] }, '지웠습니다.'), 'clip-btn clear danger'));
    box.append(actions);
    return box;
  }

  function render() {
    const card = $('clipCard');
    if (!data) return;
    if (!data.enabled) {
      card.replaceChildren(
        node('p', 'tf-status', '켜면 PC에서 복사한 글이 여기에 모여 다시 쓸 수 있습니다. 기록은 PC 메모리에만 두고 하루 뒤 지웁니다. 비밀번호도 복사하면 남을 수 있고, 같은 Tailscale의 기기에서 볼 수 있습니다.'),
        button('복사 기록 시작', () => change('/enable', { on: true }, '이제부터 PC에서 복사한 글을 모읍니다.'), 'clip-btn primary clip-wide'));
      if (data.items.length) card.append(...data.items.map(row));
      return;
    }
    const list = node('div', 'clip-list');
    list.append(...data.items.map(row));
    if (!data.items.length) list.append(node('p', 'tf-empty', 'PC에서 글을 복사하면 여기에 나옵니다.'));
    const foot = node('div', 'clip-bar clip-foot');
    const loose = data.items.filter(i => !i.pinned).length;
    const clear = button('기록 모두 지우기', () => { if (confirm('고정하지 않은 글 ' + loose + '개를 지울까요?')) change('/clear', {}, '지웠습니다.'); }, 'clip-btn clear');
    clear.disabled = !loose;
    foot.append(clear, button('기록 끄기', () => { if (confirm('기록을 끄고 고정하지 않은 글을 모두 지울까요?')) change('/enable', { on: false }, '복사 기록을 껐습니다.'); }, 'clip-btn clear'));
    const top = card.querySelector('.clip-list'), scroll = top ? top.scrollTop : 0;
    card.replaceChildren(list, foot, node('p', 'tf-status', '하루가 지나거나 VS Code를 다시 켜면 고정한 글만 남습니다.'));
    list.scrollTop = scroll;
  }

  // ---- 직접 조작에서 고르는 창 ----
  let picker = null, onPick = null;
  function closePicker() { if (picker) picker.remove(); picker = null; onPick = null; }
  function fillPicker() {
    const head = node('div', 'clip-pick-head');
    head.append(node('strong', '', '복사 기록 · 누르면 PC에 붙여넣기'), button('닫기', closePicker, 'clip-pick-close'));
    const list = node('div', 'clip-pick-list');
    if (!data) list.append(node('p', '', '불러오는 중…'));
    else if (!data.enabled && !data.items.length) list.append(node('p', '', '복사 기록이 꺼져 있습니다. 옮기기 → 복사한 글에서 켤 수 있습니다.'));
    else if (!data.items.length) list.append(node('p', '', 'PC에서 글을 복사하면 여기에 나옵니다.'));
    else data.items.forEach(item => list.append(button((item.pinned ? '📌 ' : '') + item.text, () => { const run = onPick; closePicker(); run(item); }, 'clip-pick')));
    picker.replaceChildren(head, list);
  }

  window.ClipUI = {
    // 상태를 읽을 때 함께 오는 숫자가 달라졌고 보고 있을 때만 목록을 다시 받는다
    changed(n) { if (n && n !== version && (($('pane-send').classList.contains('on') && !$('tfClip').hidden) || picker)) load(); },
    load,
    use(id) { return api('/use', { id }); },
    toggle(parent, run) {
      if (picker) { closePicker(); return; }
      picker = node('div', 'clip-picker');
      // 이 창을 누르거나 밀어도 뒤의 PC 화면이 눌리지 않게 한다
      ['pointerdown', 'pointermove', 'pointerup', 'touchend', 'mousedown', 'wheel', 'contextmenu'].forEach(t => picker.addEventListener(t, e => e.stopPropagation()));
      onPick = run;
      fillPicker();
      parent.append(picker);
      load();
    },
    close: closePicker
  };
})();
