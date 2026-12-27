const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AgentWorkspace } = require('../agent-workspace');
const { AgentSessions } = require('../agent-sessions');
const { fakeVscode } = require('./harness.cjs');

const SID = '11111111-2222-4333-8444-555555555555';
const tick = () => new Promise(r => setImmediate(r));

// 가짜 홈 폴더에 Claude 대화 기록 하나를 만든다 (실제 ~/.claude는 읽지 않는다)
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-sessions-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  const project = path.join(dir, 'home', '.claude', 'projects', 'proj');
  const cwd = path.join(dir, 'work');
  fs.mkdirSync(project, { recursive: true }); fs.mkdirSync(cwd);
  const lines = [
    { type: 'user', message: { role: 'user', content: '<command-name>/clear</command-name>' }, cwd, sessionId: SID },
    { type: 'user', message: { role: 'user', content: '출석부 저장 오류를 고쳐 주세요' }, cwd, sessionId: SID, gitBranch: 'main' },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: '확인하겠습니다.' }] } },
    { type: 'ai-title', aiTitle: '출석부 저장 오류 수정', sessionId: SID }
  ];
  fs.writeFileSync(path.join(project, SID + '.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  const records = new AgentSessions(path.join(dir, 'home'));
  const vscode = fakeVscode();
  const file = path.join(dir, 'store.json');
  return { dir, cwd, records, vscode, file, manager: () => new AgentWorkspace(vscode, file, records) };
}

function shell(vscode, name, pid) {
  const term = vscode.window.createTerminal({ name });
  term.processId = Promise.resolve(pid);
  return term;
}

test('history lists titled conversations with folder, and skips non-human first lines', t => {
  const { records, cwd } = fixture(t);
  const [h] = records.list();
  assert.equal(h.id, SID);
  assert.equal(h.title, '출석부 저장 오류 수정');
  assert.equal(h.cwd, cwd);
  assert.equal(h.branch, 'main');
  assert.equal(h.preview, '출석부 저장 오류를 고쳐 주세요');
  assert.equal(records.list({ query: '없는 말' }).length, 0);
});

test('plain terminals get IDs from the shell pid that survive an extension restart', async t => {
  const { vscode, manager } = fixture(t);
  const term = shell(vscode, 'pwsh', 4321);
  const first = manager();
  assert.equal(first.state().terminals.length, 0, 'pid를 받기 전에는 목록에 넣지 않는다');
  await tick();
  assert.equal(first.state().terminals[0].id, 'terminal-p4321');
  assert.equal(first.state().terminals[0].task, false);
  const restarted = manager();
  restarted.state(); await tick();
  assert.equal(restarted.resolve('terminal-p4321'), term);
});

test('adopting an open terminal records it without typing, and a same-named terminal does not take it over', async t => {
  const { vscode, manager } = fixture(t);
  const term = shell(vscode, 'pwsh', 4321);
  const m = manager(); m.state(); await tick();
  const s = m.adopt({ terminalId: 'terminal-p4321' });
  assert.equal(s.id, 'terminal-p4321');
  assert.equal(term.sent.length, 0);
  assert.equal(m.state().sessions[0].open, true);
  assert.equal(m.state().terminals[0].task, true);
  assert.throws(() => m.adopt({ terminalId: 'terminal-p4321' }), /이미 작업실/);
  term.dispose(); m.closed(term);
  shell(vscode, 'pwsh', 9999);
  const restarted = manager(); restarted.state(); await tick();
  const state = restarted.state();
  assert.equal(state.sessions[0].open, false);
  assert.equal(state.terminals[0].id, 'terminal-p9999');
});

test('resume opens claude --resume in the recorded folder once, then switches to that terminal', async t => {
  const { vscode, manager, cwd } = fixture(t);
  const m = manager();
  const r = m.resume({ provider: 'claude', sessionId: SID });
  assert.equal(r.switched, false);
  const term = vscode.window.terminals[0];
  assert.equal(term.sent[0].text, `claude --resume ${SID}`);
  assert.equal(term.creationOptions.cwd, fs.realpathSync(cwd));
  assert.equal(m.state().sessions[0].title, '출석부 저장 오류 수정');
  assert.equal(m.recent()[0].terminalId, r.id);
  const again = m.resume({ provider: 'claude', sessionId: SID });
  assert.deepEqual(again, { switched: true, id: r.id });
  assert.equal(vscode.window.terminals.length, 1);
  assert.throws(() => m.resume({ provider: 'claude', sessionId: 'not-an-id' }), /다시 선택/);
});

test('a Claude already running in a VS Code terminal is recognized, titled and switched to instead of reopened', async t => {
  const { vscode, records, file } = fixture(t);
  records.liveClaude = () => [{ pid: 50, sessionId: SID, status: 'busy' }];
  records.liveByShell = shells => new Map(shells.includes(4321) ? [[4321, { pid: 50, sessionId: SID, status: 'busy' }]] : []);
  shell(vscode, 'node', 4321);
  const m = new AgentWorkspace(vscode, file, records); m.state(); await tick();
  const [term] = m.state().terminals;
  assert.equal(term.agent.title, '출석부 저장 오류 수정');
  assert.equal(term.agent.status, 'busy');
  // 알림에 담긴 대화 번호가 정확히 맞는 터미널만 연다
  assert.equal(m.openTerminalFor(undefined, SID), 'terminal-p4321');
  assert.equal(m.openTerminalFor('no-such', 'other-chat'), '');
  assert.deepEqual(m.resume({ provider: 'claude', sessionId: SID }), { switched: true, id: 'terminal-p4321' });
  assert.equal(vscode.window.terminals.length, 1);
  const adopted = m.adopt({ terminalId: 'terminal-p4321' });
  assert.equal(adopted.agentId, 'claude');
  assert.equal(adopted.title, '출석부 저장 오류 수정');
  // VS Code 밖에서 돌고 있는 대화는 새로 열지 않는다
  records.liveByShell = () => new Map();
  const outside = new AgentWorkspace(fakeVscode(), path.join(path.dirname(file), 'other.json'), records);
  assert.equal(outside.recent()[0].runningElsewhere, true);
  assert.throws(() => outside.resume({ provider: 'claude', sessionId: SID }), /다른 터미널 창/);
});
