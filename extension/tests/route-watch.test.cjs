const { test } = require('node:test');
const assert = require('node:assert/strict');
const { watchRemoteRoute } = require('../port-watch');
const { remoteFile } = require('./harness.cjs');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

test('원격 주소가 연속 실패하면 한 번씩만 재확인하고 복구 후 횟수를 초기화한다', async () => {
  const results = ['network', 'ok', 'http-502', 'network', 'ok', 'network', 'network', 'ok'];
  let n = 0;
  const syncAt = [], messages = [];
  let finish;
  const done = new Promise(resolve => { finish = resolve; });
  const handle = watchRemoteRoute({
    every: 5, retry: 3, read: () => ({ padUrl: 'https://pc.tail1.ts.net' }),
    probe: async () => results[n++],
    sync: async () => { syncAt.push(n); await new Promise(resolve => setTimeout(resolve, 10)); },
    log: message => { messages.push(message); if (n === results.length) finish(); }
  });
  const timeout = setTimeout(finish, 2500);
  try { await done; } finally { handle.stop(); clearTimeout(timeout); }
  assert.deepEqual(syncAt, [4, 7]);
  assert.equal(messages.filter(m => m.includes('recovered')).length, 3);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(n, results.length);
});

test('정기 점검은 저장된 계정과 주소가 다르면 설정을 건드리지 않고, 실패해도 이전 상태를 보존한다', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-route-'));
  try {
    const dir = path.join(root, 'vscode-remote');
    fs.mkdirSync(dir);
    const start = path.join(root, 'auto-start-remote.ps1');
    const stateFile = path.join(dir, 'state.json');
    const marker = path.join(root, 'checked');
    const original = fs.readFileSync(remoteFile('auto-start-remote.ps1'), 'utf8');
    fs.writeFileSync(start, original.replaceAll('VSCodeRemoteAutoStart', 'TestServe' + process.pid));
    fs.writeFileSync(path.join(root, 'tailscale-serve.ps1'), [
      "function Get-RemoteTailscaleJson { return @{ BackendState='Running' } }",
      "function Get-RemoteIdentity { return @{ Dns='pc.tail1.ts.net'; LoginSha256='a' * 64 } }",
      "function Sync-RemoteServe { [IO.File]::WriteAllText((Join-Path $env:LOCALAPPDATA 'checked'), 'ok'); return @{error='unknown'} }",
      "function Save-RemoteServeState { throw 'cannot change state' }"
    ].join('\n'));
    for (const [host, hash, match] of [['pc', 'b', false], ['other', 'a', false], ['pc', 'a', true]]) {
      const saved = JSON.stringify({ padUrl: 'https://' + host + '.tail1.ts.net', loginSha256: hash.repeat(64) });
      fs.writeFileSync(stateFile, saved);
      execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', start, '-TailscaleOnly', '-CheckExisting'],
        { env: { ...process.env, LOCALAPPDATA: root }, windowsHide: true, timeout: 15000 });
      assert.equal(fs.existsSync(marker), match);
      assert.equal(fs.readFileSync(stateFile, 'utf8'), saved);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
