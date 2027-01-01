/* Mobile task workspace. Agent output is shown in the chat view (text) or the PC viewer. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const labels = { opened: '터미널 열림', sent: '입력 보냄', waiting: '입력 대기', done: '완료', stopped: '중단 요청', closed: '닫힘', detached: '연결 없음', error: '오류' };
  const liveLabels = { busy: '작업 중', working: '작업 중', idle: '입력 대기', done: '완료', blocked: '답변 필요' };
  let state = { agents: [], sessions: [], terminals: [] };
  let selected = '';
  let selection = 0;
  let hasSeenTarget = false;
  try { selected = localStorage.getItem('remote_workspace_target') || ''; } catch (_) {}
  let showClosed = false;
  let signature = '';
  let dialogReturnFocus;
  let pendingTask = null; // 알림으로 들어왔지만 아직 목록에 없는 작업

  function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function button(text, fn, cls) {
    const b = node('button', cls || 'ws-button', text);
    b.type = 'button'; b.onclick = fn;
    return b;
  }
  function remember(id) {
    selection++;
    selected = id;
    try { localStorage.setItem('remote_workspace_target', id); } catch (_) {}
    signature = '';
    render();
  }
  async function request(action, fields) {
    try {
      return await fetchT('/api/workspace', 60000, async res => {
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || '작업을 처리하지 못했습니다.');
        return data.result;
      }, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ action }, fields || {}))
      });
    } catch (e) {
      if (e.name === 'AbortError' || e.name === 'TypeError') throw new Error('응답을 받지 못했습니다. 작업 목록을 확인한 뒤 다시 시도하세요.');
      throw e;
    }
  }
  function report(err) { showToast(err.message || 'PC에 연결하지 못했습니다.'); }
  async function select(id) {
    pendingTask = null; // 직접 고르면 알림으로 온 것은 잊는다
    // PC가 창을 앞으로 가져오는 동안에도 새로 쓰는 글은 방금 누른 터미널에 속한다.
    if (!state.terminals.some(t => t.id === id)) { showToast('닫힌 작업입니다. 다른 작업을 골라 주세요.'); return; }
    remember(id);
    const choice = selection;
    showSelectedTerminal();
    try {
      await request('selectSession', { id });
    } catch (e) { if (selection === choice) report(e); }
    if (selection === choice) await loadState();
  }
  function target() { return state.terminals.find(t => t.id === selected); }

  const root = $('workspaceRoot');
  root.innerHTML = '<div class="ws-heading"><div><span class="ws-eyebrow">내 PC의 에이전트</span><h2>AI 작업실 <span id="wsCount"></span></h2></div><div class="ws-head-actions"><button type="button" class="ws-button" id="wsResume">이전 대화</button><button type="button" class="ws-button ws-primary" id="wsNew">＋ 새 작업</button></div></div>' +
    '<div id="wsError" class="ws-error" role="status" hidden></div><div id="wsTasks" class="ws-tasks"></div>' +
    '<div class="ws-footer"><button type="button" id="wsHistory" class="ws-text">닫힌 작업 보기</button><button type="button" id="wsManage" class="ws-text">에이전트 관리 ↗</button></div>' +
    '<div class="ws-target" id="wsTarget" role="status"></div>';
  $('wsNew').onclick = () => newSession();
  $('wsResume').onclick = () => openRecent();
  $('wsHistory').onclick = () => { showClosed = !showClosed; signature = ''; render(); };
  $('wsManage').onclick = () => { setMenuTab('agent'); scrollToRemoteTools($('workspaceAgents')); };

  const dialog = document.createElement('dialog');
  dialog.id = 'wsDialog';
  dialog.className = 'ws-dialog';
  dialog.setAttribute('aria-labelledby', 'wsDialogTitle');
  dialog.innerHTML = '<form id="wsForm"><div class="ws-heading"><h2 id="wsDialogTitle"></h2><button type="button" id="wsDismiss" class="ws-dismiss" aria-label="닫기">×</button></div><div id="wsFields"></div><p id="wsFormError" class="ws-error" role="alert"></p><div class="ws-dialog-actions"><button type="button" class="ws-button" id="wsCancel">취소</button><button class="ws-button ws-primary" type="submit" id="wsSave">저장</button></div></form>';
  document.body.appendChild(dialog);
  function closeDialog() { dialog.close(); if (dialogReturnFocus?.isConnected) dialogReturnFocus.focus(); }
  $('wsCancel').onclick = closeDialog;
  $('wsDismiss').onclick = closeDialog;
  dialog.addEventListener('click', e => { if (e.target === dialog && !$('wsSave').disabled) closeDialog(); });
  dialog.addEventListener('cancel', e => { if ($('wsSave').disabled) e.preventDefault(); });

  function inputField(label, id, value, options) {
    options = options || {};
    const wrapper = node('label', 'ws-field');
    wrapper.appendChild(node('span', '', label));
    const input = node(options.multiline ? 'textarea' : 'input');
    input.id = id; input.name = id; input.value = value || '';
    input.autocomplete = 'off'; input.spellcheck = false;
    if (options.required) input.required = true;
    input.maxLength = options.max || 1024;
    if (options.placeholder) input.placeholder = options.placeholder;
    if (options.multiline) input.rows = 7;
    if (options.type) input.type = options.type;
    wrapper.appendChild(input);
    $('wsFields').appendChild(wrapper);
    return input;
  }
  function agentSelect(value) {
    const wrapper = node('label', 'ws-field');
    wrapper.appendChild(node('span', '', '사용할 에이전트'));
    const select = node('select'); select.id = 'wsAgent'; select.required = true; select.setAttribute('aria-label', '사용할 에이전트');
    state.agents.forEach(a => { const o = node('option', '', a.name); o.value = a.id; select.appendChild(o); });
    if (value) select.value = value;
    wrapper.appendChild(select); $('wsFields').appendChild(wrapper);
    return select;
  }
  function openDialog(title, saveLabel, populate, submit) {
    dialogReturnFocus = document.activeElement;
    $('wsDialogTitle').textContent = title;
    $('wsFields').replaceChildren(); $('wsFormError').textContent = '';
    $('wsSave').textContent = saveLabel || '';
    $('wsSave').classList.remove('ws-close-button');
    $('wsSave').hidden = !submit;
    $('wsCancel').textContent = submit ? '취소' : '닫기';
    populate();
    $('wsForm').onsubmit = async e => {
      e.preventDefault();
      if (!submit || $('wsSave').disabled) return;
      setDialogBusy(true);
      $('wsFormError').textContent = '';
      try { await submit(); await loadState(); closeDialog(); }
      catch (err) { $('wsFormError').textContent = err.message || 'PC에 연결하지 못했습니다. 입력 내용은 유지했습니다.'; }
      finally { setDialogBusy(false); }
    };
    dialog.showModal();
  }
  function setDialogBusy(busy) {
    $('wsSave').disabled = $('wsCancel').disabled = $('wsDismiss').disabled = busy;
    $('wsFields').inert = busy;
    $('wsFields').setAttribute('aria-busy', String(busy));
  }
  function newSession(agentId, previous) {
    if (!state.agents.length) { editAgent(); return; }
    openDialog(previous ? '다른 에이전트에 이어 맡기기' : '새 작업', '작업 열기', () => {
      const picker = agentSelect(agentId);
      inputField('작업 이름', 'wsTitle', previous ? previous.title : '', { required: true, max: 80, placeholder: '예: 출석체크 오류 수정' });
      const agent = state.agents.find(a => a.id === picker.value);
      const cwd = inputField('PC의 작업 폴더', 'wsCwd', previous?.cwd || agent?.cwd || state.defaultCwd, { required: true });
      picker.onchange = () => { const a = state.agents.find(a => a.id === picker.value); if (!previous) cwd.value = a?.cwd || state.defaultCwd || ''; };
      $('wsFields').appendChild(node('p', 'ws-help', '기존 작업을 유지하고 새 터미널을 엽니다. 같은 폴더의 파일은 함께 사용합니다.'));
      if (previous) $('wsFields').appendChild(node('p', 'ws-help', '인계 내용을 입력창에 준비합니다. 새 에이전트가 실행되면 내용을 확인하고 직접 보내세요.'));
    }, async () => {
      // Read the source record before opening a terminal so a failed handoff never opens an empty task.
      const draft = previous ? (await request('handoff', { id: previous.id })).text : '';
      const session = await request('createSession', { agentId: $('wsAgent').value, title: $('wsTitle').value, cwd: $('wsCwd').value });
      remember(session.id);
      showSelectedTerminal();
      if (draft) { $('promptInput').value = draft; syncSend(); }
      showToast('새 작업을 열었습니다. 에이전트 실행 화면을 확인하세요.');
    });
  }
  function editAgent(agent) {
    openDialog(agent ? '에이전트 편집' : '에이전트 추가', '저장', () => {
      inputField('이름', 'wsAgentName', agent?.name || '', { required: true, max: 40, placeholder: '예: Gemini' });
      inputField('실행 명령', 'wsCommand', agent?.command || '', { required: true, placeholder: '예: gemini' });
      inputField('기본 작업 폴더 (선택)', 'wsAgentCwd', agent?.cwd || '', { placeholder: state.defaultCwd || '비우면 현재 VS Code 작업 폴더' });
      inputField('구분 색', 'wsColor', agent?.color || '#527ed0', { type: 'color', max: 7 });
      $('wsFields').appendChild(node('p', 'ws-help', 'PC에 설치하고 로그인한 도구의 실행 명령을 입력하세요. 저장한 명령은 새 작업을 열 때 실행합니다.'));
    }, async () => {
      await request('saveAgent', { id: agent?.id, name: $('wsAgentName').value, command: $('wsCommand').value, cwd: $('wsAgentCwd').value, color: $('wsColor').value });
      showToast('에이전트를 저장했습니다.');
    });
  }
  function editTask(s) {
    openDialog('작업 메모·상태', '저장', () => {
      inputField('작업 이름', 'wsTitle', s.title, { required: true, max: 80 });
      const wrap = node('label', 'ws-field'); wrap.appendChild(node('span', '', '작업 상태'));
      const select = node('select'); select.id = 'wsTaskStatus'; select.setAttribute('aria-label', '작업 상태');
      ['opened', 'sent', 'waiting', 'done', 'stopped'].forEach(k => { const o = node('option', '', labels[k]); o.value = k; select.appendChild(o); });
      select.value = ['opened', 'sent', 'waiting', 'done', 'stopped'].includes(s.status) ? s.status : 'opened';
      wrap.appendChild(select); if (s.open) $('wsFields').appendChild(wrap);
      inputField('완료한 일·남은 일·주의할 점', 'wsNotes', s.notes, { multiline: true, max: 8000, placeholder: '다음 에이전트가 알아야 할 내용을 적어 주세요.' });
    }, () => request('updateSession', Object.assign({ id: s.id, title: $('wsTitle').value, notes: $('wsNotes').value }, s.open ? { status: $('wsTaskStatus').value } : {})));
  }
  function renameTerminal(id, name, herdr) {
    openDialog('이름 바꾸기', '저장', () => {
      const input = inputField('이름', 'wsRename', name, { required: true, max: 80 });
      if (herdr) $('wsFields').appendChild(node('p', 'ws-help', 'Herdr는 이름 바꾸기를 지원하지 않아 이 작업실에서 보이는 이름만 바뀝니다.'));
      setTimeout(() => input.select(), 0);
    }, async () => {
      const r = await request('renameTerminal', { id, name: $('wsRename').value });
      showToast(r.tab || herdr ? '이름을 바꿨습니다.' : '작업실 이름만 바꿨습니다. VS Code 탭 이름은 그대로입니다.');
    });
  }
  function closeTerminal(id, name, agent) {
    openDialog('터미널 닫기', '닫기', () => {
      $('wsFields').appendChild(node('p', 'ws-close-name', name));
      const busy = agent && ['busy', 'working'].includes(agent.status);
      if (busy) $('wsFields').appendChild(node('p', 'ws-close-warn', '지금 AI가 작업 중입니다. 닫으면 작업이 중간에 멈춥니다.'));
      $('wsFields').appendChild(node('p', 'ws-help', '이 터미널에서 실행 중인 프로그램도 함께 끝나며 되돌릴 수 없습니다.' + (agent ? ' AI와 나눈 대화는 남아 있어 [이전 대화]에서 이어서 열 수 있습니다.' : '')));
    }, async () => {
      await request('closeTerminal', { id });
      showToast('터미널을 닫았습니다.');
    });
    $('wsSave').classList.add('ws-close-button');
  }
  // 이미 열려 있는 터미널을 작업실에 등록 (터미널에는 아무것도 입력하지 않는다)
  async function adopt(t) {
    try {
      await request('adoptTerminal', { terminalId: t.id });
      remember(t.id);
      await loadState();
      showToast('작업실에 추가했어요. 메모·상태와 이어 맡기기를 쓸 수 있어요.');
    } catch (e) { report(e); }
  }
  function ago(iso) {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (!(m >= 1)) return '방금';
    if (m < 60) return m + '분 전';
    const h = Math.round(m / 60);
    if (h < 24) return h + '시간 전';
    const d = Math.round(h / 24);
    return d < 30 ? d + '일 전' : iso.slice(0, 10);
  }
  function shortFolder(p) { return String(p || '').split(/[\\/]/).filter(Boolean).slice(-2).join('/'); }
  // /resume처럼 지난 대화 목록. 고르면 그 폴더에서 claude --resume(또는 codex resume)으로 새 터미널을 연다.
  function openRecent() {
    let timer, token = 0, list;
    const current = mine => mine === token && dialog.open && list.isConnected;
    async function load(query, mine) {
      if (!current(mine)) return;
      if (!list.childElementCount) list.appendChild(node('p', 'ws-empty', '대화 기록을 읽는 중…'));
      try {
        const items = await request('recentChats', { query });
        if (!current(mine)) return;
        list.replaceChildren();
        if (!items.length) list.appendChild(node('p', 'ws-empty', query ? '찾는 대화가 없어요.' : '이 PC에 남은 Claude·Codex 대화가 없어요.'));
        items.forEach(h => {
          const b = button('', () => resume(h), 'ws-recent');
          const line = node('span', 'ws-task-line');
          line.appendChild(node('span', 'ws-agent-name', (h.provider === 'codex' ? 'Codex' : 'Claude') + ' · ' + ago(h.updatedAt)));
          if (h.terminalId) line.appendChild(node('span', 'ws-state ws-state-done', '열려 있음 · 전환'));
          else if (h.runningElsewhere) line.appendChild(node('span', 'ws-state ws-state-waiting', '다른 곳에서 실행 중'));
          b.appendChild(line);
          b.appendChild(node('strong', '', h.title));
          if (h.preview && h.preview !== h.title) b.appendChild(node('span', 'ws-recent-preview', h.preview));
          const folder = node('span', 'ws-folder', shortFolder(h.cwd) + (h.branch ? ' · ' + h.branch : '')); folder.title = h.cwd; b.appendChild(folder);
          b.disabled = h.runningElsewhere;
          list.appendChild(b);
        });
      } catch (e) {
        if (current(mine)) $('wsFormError').textContent = e.message;
      }
    }
    async function resume(h) {
      if ($('wsSave').disabled || !dialog.open || !list.isConnected) return;
      clearTimeout(timer);
      token++;
      setDialogBusy(true);
      $('wsDialogTitle').textContent = '대화 여는 중…';
      $('wsFormError').textContent = '';
      try {
        const r = await request('resumeChat', { provider: h.provider, sessionId: h.id });
        remember(r.id);
        showSelectedTerminal();
        await loadState();
        closeDialog();
        showToast(r.switched ? '이미 열려 있는 터미널로 전환했어요.' : '대화를 이어서 열었어요. 실행 화면을 확인하세요.');
      } catch (e) {
        $('wsDialogTitle').textContent = '이전 대화 이어서 열기';
        $('wsFormError').textContent = e.message;
      } finally { setDialogBusy(false); }
    }
    openDialog('이전 대화 이어서 열기', '', () => {
      const q = inputField('찾기', 'wsRecentQuery', '', { type: 'search', placeholder: '제목·내용·폴더로 찾기', max: 100 });
      q.oninput = () => {
        clearTimeout(timer);
        const mine = ++token;
        list.replaceChildren();
        $('wsFormError').textContent = '';
        timer = setTimeout(() => load(q.value, mine), 250);
      };
      list = node('div', 'ws-recent-list'); list.id = 'wsRecentList'; $('wsFields').appendChild(list);
      $('wsFields').appendChild(node('p', 'ws-help', '고르면 그 폴더에서 새 터미널을 열고 대화를 이어 갑니다. 이미 VS Code나 Herdr 터미널에서 실행 중인 대화는 그 터미널로 전환합니다.'));
    }, null);
    load('', ++token);
  }
  async function removeAgent(a) {
    if (!confirm(a.name + '을 에이전트 목록에서 삭제할까요? 기존 작업은 유지됩니다.')) return;
    try { await request('deleteAgent', { id: a.id }); await loadState(); } catch (e) { report(e); }
  }
  async function forget(s) {
    if (!confirm('“' + s.title + '”의 작업 기록과 메모를 지울까요?')) return;
    try { await request('forgetSession', { id: s.id }); await loadState(); } catch (e) { report(e); }
  }
  function render() {
    const sig = JSON.stringify([state, selected, showClosed]);
    if (signature === sig) return;
    signature = sig;
    const available = state.workspaceAvailable !== false;
    $('wsNew').disabled = !available || !!state.error;
    $('wsError').hidden = available && !state.error;
    $('wsError').textContent = state.error || 'VS Code 연결을 기다리고 있습니다. PC 화면 제어는 계속 사용할 수 있습니다.';
    const open = state.sessions.filter(s => s.open);
    const total = open.length + state.terminals.filter(t => !t.task).length;
    $('wsCount').textContent = total ? String(total) : '';
    const tasks = $('wsTasks'); tasks.replaceChildren();
    const visible = state.sessions.filter(s => s.open || showClosed);
    const loose = state.terminals.filter(t => !t.task);
    if (!visible.length && !loose.length) tasks.appendChild(node('p', 'ws-empty', '에이전트를 골라 새 작업을 열어 보세요. 같은 에이전트도 여러 작업으로 나눌 수 있습니다.'));
    visible.forEach(s => {
      const a = state.agents.find(a => a.id === s.agentId);
      const card = node('article', 'ws-task' + (s.id === selected ? ' is-selected' : ''));
      card.style.setProperty('--agent-color', a?.color || '#527ed0');
      const main = button('', () => select(s.id), 'ws-task-main'); main.disabled = !s.open;
      main.setAttribute('aria-pressed', String(s.id === selected));
      const line = node('span', 'ws-task-line');
      line.appendChild(node('span', 'ws-agent-name', s.agentName));
      const live = s.open && state.terminals.find(t => t.id === s.id)?.agent;
      // Herdr는 에이전트의 지금 상태를 바로 알려 주므로 기록해 둔 상태보다 그것을 보여 준다
      const now = state.platform === 'herdr' && live && liveLabels[live.status];
      line.appendChild(node('span', 'ws-state ws-state-' + (now ? (live.status === 'blocked' ? 'waiting' : live.status === 'done' ? 'done' : 'live') : s.status), now || labels[s.status] || '상태 확인'));
      main.appendChild(line); main.appendChild(node('strong', '', s.title));
      if (live && live.title && live.title !== s.title) main.appendChild(node('span', 'ws-live', 'Claude 대화 · ' + live.title));
      const folder = node('span', 'ws-folder', s.cwd); folder.title = s.cwd; main.appendChild(folder);
      card.appendChild(main);
      if (s.status === 'detached') {
        card.appendChild(node('p', 'ws-task-note', '연결할 VS Code 터미널이 없어요. 이어 맡기기로 이전 메모를 새 작업에 가져올 수 있어요.'));
      }
      const actions = node('div', 'ws-task-actions');
      if (s.open) actions.appendChild(button('이름 바꾸기', () => renameTerminal(s.id, s.title), 'ws-text'));
      actions.appendChild(button('메모·상태', () => editTask(s), 'ws-text'));
      actions.appendChild(button('이어 맡기기', () => newSession(undefined, s), 'ws-text'));
      if (s.open) actions.appendChild(button('닫기', () => closeTerminal(s.id, s.title, live), 'ws-text ws-danger'));
      if (!s.open) actions.appendChild(button('기록 삭제', () => forget(s), 'ws-text ws-danger'));
      card.appendChild(actions); tasks.appendChild(card);
    });
    if (loose.length) {
      const title = node('p', 'ws-section', 'PC에 열려 있는 터미널');
      tasks.appendChild(title);
    }
    loose.forEach(t => {
      const card = node('article', 'ws-task ws-loose' + (t.id === selected ? ' is-selected' : ''));
      card.style.setProperty('--agent-color', t.agent ? (state.agents.find(a => a.id === t.agent.provider)?.color || '#d97745') : 'var(--sep)');
      const main = button('', () => select(t.id), 'ws-task-main');
      main.setAttribute('aria-pressed', String(t.id === selected));
      const line = node('span', 'ws-task-line');
      line.appendChild(node('span', 'ws-agent-name', (t.agent ? (t.agent.provider === 'codex' ? 'Codex' : 'Claude') : '터미널') + (t.space ? ' · ' + t.space : t.source === 'herdr' ? ' · Herdr' : ' · VS Code')));
      const st = t.agent ? liveLabels[t.agent.status] : t.active ? 'PC에서 보는 중' : '';
      if (st) line.appendChild(node('span', 'ws-state' + (['idle', 'blocked'].includes(t.agent?.status) ? ' ws-state-waiting' : ''), st));
      main.appendChild(line);
      const shown = (!t.renamed && t.agent && t.agent.title) || t.name;
      main.appendChild(node('strong', '', shown));
      const folder = node('span', 'ws-folder', t.cwd || t.name); folder.title = t.cwd || t.name; main.appendChild(folder);
      card.appendChild(main);
      const actions = node('div', 'ws-task-actions'), herdr = t.source === 'herdr';
      actions.appendChild(button('이름 바꾸기', () => renameTerminal(t.id, shown.slice(0, 80), herdr), 'ws-text'));
      // 작업 기록은 VS Code 터미널 기준이라 Herdr 터미널은 작업으로 등록하지 않는다
      if (!herdr) actions.appendChild(button('작업실에 추가', () => adopt(t), 'ws-text'));
      actions.appendChild(button('닫기', () => closeTerminal(t.id, shown, t.agent), 'ws-text ws-danger'));
      card.appendChild(actions);
      tasks.appendChild(card);
    });
    $('wsHistory').textContent = showClosed ? '닫힌 작업 숨기기' : '닫힌 작업 보기';
    const t = target();
    $('wsTarget').textContent = t ? '입력 대상 · ' + (state.sessions.find(s => s.id === selected)?.title || t.name) : selected ? '선택한 터미널이 없습니다 · 열린 작업을 선택하세요' : '입력할 작업 또는 터미널을 선택하세요';
    $('wsTarget').classList.toggle('is-missing', !t);
    showDockTarget();
    const manager = $('workspaceAgents'); manager.replaceChildren();
    const heading = node('div', 'ws-heading'); heading.appendChild(node('h2', '', '에이전트'));
    heading.appendChild(button('＋ 추가', () => editAgent(), 'ws-button ws-primary')); manager.appendChild(heading);
    manager.appendChild(node('p', 'ws-help', '도구별 실행 명령과 기본 폴더를 관리합니다. 실행 상태는 채팅이나 모니터 화면에서 확인할 수 있습니다.'));
    state.agents.forEach(a => {
      const row = node('div', 'ws-agent-row'); row.style.setProperty('--agent-color', a.color);
      const launch = button('', () => newSession(a.id), 'ws-agent-launch');
      launch.appendChild(node('strong', '', a.name)); launch.appendChild(node('code', '', a.command)); launch.disabled = !available || !!state.error;
      row.appendChild(launch); row.appendChild(button('편집', () => editAgent(a), 'ws-text'));
      row.appendChild(button('삭제', () => removeAgent(a), 'ws-text ws-danger')); manager.appendChild(row);
    });
    manager.appendChild(node('p', 'ws-help', 'Claude·Codex 완료/대기 훅이 연결된 새 작업은 상태가 자동 반영됩니다. 다른 도구는 메모·상태에서 직접 변경하세요.'));
  }
  // 하단 입력 막대의 '보낼 곳' 표시 (PC 창 모드일 때는 그대로 둔다)
  function showDockTarget() {
    const box = $('dockTarget'), text = $('dockTargetText');
    if (!box || !text || box.classList.contains('pc-mode')) return;
    const t = target();
    text.textContent = t ? (state.sessions.find(s => s.id === selected)?.title || t.name) : '작업을 선택하세요';
    box.classList.toggle('is-missing', !t);
    promptDrafts.select(selected, t ? text.textContent : '선택한 작업 없음');
  }
  window.AgentWorkspaceUI = {
    refreshTarget: showDockTarget,
    get selectedTerminalId() { return selected; },
    hasTerminal(id) { return state.terminals.some(t => t.id === id); },
    acceptState(data) {
      state = Object.assign({ agents: [], sessions: [], terminals: [], workspaceAvailable: false }, data);
      const stale = selected && !state.terminals.some(t => t.id === selected) && !state.sessions.some(s => s.id === selected);
      // 접속 중 선택한 터미널이 사라져도 작성 중인 글의 목적지를 다른 작업으로 바꾸지 않는다.
      if ((!selected || (stale && !hasSeenTarget && !selection)) && state.terminals.length) remember((state.terminals.find(t => t.active) || state.terminals[0]).id);
      if (target()) hasSeenTarget = true;
      render();
      if (pendingTask) { const p = pendingTask; pendingTask = null; this.openTask(p.id, p.until); }
    },
    // 알림을 눌렀을 때: 그 작업의 채팅을 연다
    openTask(id, until = Date.now() + 7000) {
      setMenuTab('agent');
      if (!state.terminals.some(t => t.id === id)) {
        // 앱을 막 열었거나 VS Code가 막 켜졌으면 목록이 덜 찼을 수 있어, 목록을 두어 번 더 받아 본 뒤에 닫혔다고 한다
        if (Date.now() < until) pendingTask = { id, until };
        else showToast('그 작업의 터미널은 닫혔습니다.');
        return;
      }
      window.scrollTo(0, 0);
      select(id);
    },
    selectTerminal(id) { return select(id); },
    get hasTarget() { return !!target(); },
    get available() { return state.workspaceAvailable !== false; },
    isSelected(id) { return id === selected; }
  };
  render();
})();
