// 터미널 닫기·이름 바꾸기 시험 (가짜 VS Code·Herdr)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadExtension } = require('./harness.cjs');

async function setup(t, herdrRun) {
  const app = await loadExtension(undefined, herdrRun);
  t.after(() => app.close());
  const w = app.vscode.window;
  app.renamed = [];
  let pid = 100;
  app.open = (name, slow) => {
    const term = w.createTerminal({ name });
    term.processId = Promise.resolve(++pid);
    if (slow) term.show = () => {}; // 활성화되지 않는 경우
    term.dispose = () => { w.terminals = w.terminals.filter(x => x !== term); if (w.activeTerminal === term) w.activeTerminal = w.terminals[0]; app.workspace.closed(term); };
    return term;
  };
  app.vscode.commands.executeCommand = async (cmd, arg) => { if (cmd === 'workbench.action.terminal.renameWithArg') { app.renamed.push([w.activeTerminal.name, arg.name]); w.activeTerminal.name = arg.name; } };
  app.act = async (action, body) => (await fetch(app.url + '/api/workspace', { method: 'POST', body: JSON.stringify({ action, ...body }) })).json();
  app.state = async () => (await fetch(app.url + '/api/state')).json();
  app.ids = async () => { await app.state(); await new Promise(r => setTimeout(r, 10)); return (await app.state()).terminals; };
  return app;
}

test('renaming changes the right VS Code tab, keeps the view, and survives until the terminal closes', async t => {
  const app = await setup(t);
  const a = app.open('pwsh'), b = app.open('cmd');
  app.vscode.window.activeTerminal = b;
  const [ta] = await app.ids();
  assert.deepEqual((await app.act('renameTerminal', { id: ta.id, name: ' 홈페이지  서버 ' })).result, { name: '홈페이지 서버', tab: true });
  assert.deepEqual([a.name, b.name], ['홈페이지 서버', 'cmd']);
  assert.equal(app.vscode.window.activeTerminal, b); // 보던 터미널로 되돌린다
  const shown = (await app.state()).terminals[0];
  assert.deepEqual([shown.name, shown.renamed], ['홈페이지 서버', true]);
  for (const name of ['', '   ', 'x'.repeat(81), null, 5]) assert.equal((await app.act('renameTerminal', { id: ta.id, name })).ok, false);
  assert.equal((await app.act('closeTerminal', { id: ta.id })).ok, true);
  assert.equal(app.workspace.store.names[ta.id], undefined);
  assert.deepEqual(app.vscode.window.terminals, [b]);
});

test('a terminal that does not become active is never renamed by mistake', async t => {
  const app = await setup(t);
  app.open('hidden', true); const b = app.open('cmd');
  app.vscode.window.activeTerminal = b;
  const [ta] = await app.ids();
  assert.equal((await app.act('renameTerminal', { id: ta.id, name: '새 이름' })).result.tab, false);
  assert.equal(b.name, 'cmd'); assert.deepEqual(app.renamed, []);
  assert.equal((await app.state()).terminals[0].name, '새 이름'); // 작업실 이름은 바뀐다
});

test('task names stay linked to their terminal, and closing keeps the record', async t => {
  const app = await setup(t);
  const s = (await app.act('createSession', { agentId: 'codex', title: '처음 이름', cwd: '' })).result;
  const term = app.vscode.window.terminals[0];
  term.dispose = () => { app.vscode.window.terminals = []; app.workspace.closed(term); };
  await app.act('updateSession', { id: s.id, title: '바꾼 이름', notes: '메모' });
  assert.equal(term.name, `Codex · 바꾼 이름 [${s.id.slice(0, 8)}]`);
  const saved = app.workspace.store.sessions[0];
  assert.deepEqual([saved.title, saved.terminalName], ['바꾼 이름', term.name]);
  assert.equal((await app.act('closeTerminal', { id: s.id })).ok, true);
  const after = (await app.state()).sessions[0];
  assert.deepEqual([after.open, after.status, after.notes], [false, 'closed', '메모']);
  assert.equal((await app.act('closeTerminal', { id: s.id })).ok, false);
});

test('closing always needs an explicit target', async t => {
  const app = await setup(t);
  app.open('pwsh'); app.vscode.window.activeTerminal = app.vscode.window.terminals[0];
  for (const id of [undefined, '', null, 0, 'terminal-p999', 'herdr:--help']) assert.equal((await app.act('closeTerminal', { id })).ok, false, String(id));
  assert.equal(app.vscode.window.terminals.length, 1);
});

test('Herdr terminals can be renamed in the workspace and closed', async t => {
  const calls = []; let live = true;
  const app = await setup(t, async args => {
    calls.push(args.join(' '));
    if (args[0] === 'ls') return { terminals: live ? [{ address: 't1', agent: 'claude-code', cwd: 'C:/w', state: 'live', status: 'idle' }] : [] };
    if (args[0] === 'get') return { title: '원래 제목', cols: 80, pid: 1, foreground: { name: 'claude.exe' } };
    if (args[0] === 'kill') { live = false; return {}; }
    return {};
  });
  assert.equal((await app.act('renameTerminal', { id: 'herdr:t1', name: '헤르더 작업' })).result.tab, false);
  assert.equal((await app.state()).terminals[0].name, '헤르더 작업');
  assert.equal((await app.act('renameTerminal', { id: 'herdr:t9', name: 'x' })).ok, false);
  assert.equal((await app.act('closeTerminal', { id: 'herdr:t1' })).ok, true);
  assert.ok(calls.includes('kill --json t1'));
  assert.equal((await app.state()).terminals.length, 0);
  assert.deepEqual(app.workspace.store.names, {});
});
