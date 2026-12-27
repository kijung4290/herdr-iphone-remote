// 음성 입력의 서버 쪽 시험. 가짜 일꾼을 써서 파이썬과 모델은 켜지 않는다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Speech } = require('../speech');
const { loadExtension } = require('./harness.cjs');

function fakeWorker(reply) {
  const p = Object.assign(new EventEmitter(), {
    stdout: Object.assign(new EventEmitter(), { setEncoding() {} }), stderr: Object.assign(new EventEmitter(), { setEncoding() {} }), jobs: [],
    say(...messages) { p.stdout.emit('data', messages.map(m => JSON.stringify(m) + '\n').join('')); }
  });
  p.stdin = Object.assign(new EventEmitter(), {
    write(v) { if (typeof v === 'string') p.jobs.push(JSON.parse(v)); else { p.jobs.at(-1).pcm = v; if (reply) setImmediate(() => p.say({ id: p.jobs.at(-1).id, text: reply })); } },
    end() { p.ended = true; setImmediate(() => p.emit('exit', 0)); }
  });
  return p;
}
function setup(t, options = {}, saved) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-')), file = path.join(dir, 'speech.json');
  if (saved) fs.writeFileSync(file, '\uFEFF' + JSON.stringify(saved));
  const procs = [], killed = [];
  const speech = new Speech({ file, start: c => { const p = fakeWorker(); p.config = c; procs.push(p); return p; }, kill: p => killed.push(p), ...options });
  t.after(() => { speech.stop(); return fs.promises.rm(dir, { recursive: true, force: true }); });
  return { speech, procs, killed };
}
const pcm = Buffer.alloc(32000);

test('one worker is warmed once and each answer goes to its own request', async t => {
  const { speech, procs } = setup(t);
  speech.warm(); speech.warm();
  const a = speech.transcribe(pcm), b = speech.transcribe(pcm);
  assert.equal(procs.length, 1);
  const [ja, jb] = procs[0].jobs;
  assert.deepEqual([ja.bytes, ja.language, ja.pcm.length], [32000, 'ko', 32000]);
  const line = JSON.stringify({ id: jb.id, text: '둘째' }) + '\n';
  procs[0].stdout.emit('data', JSON.stringify({ ready: true }) + '\n' + line.slice(0, 9)); // 줄이 나뉘어 와도
  procs[0].stdout.emit('data', line.slice(9));
  procs[0].say({ id: ja.id, text: '첫째' });
  assert.deepEqual(await Promise.all([a, b]), ['첫째', '둘째']);
});

test('names in speech.json are passed on, with sensible defaults', async t => {
  const { speech, procs } = setup(t, {}, { words: '온앤쿨, 킥루', model: 'base' });
  const done = speech.transcribe(pcm);
  assert.deepEqual([procs[0].config.model, /커밋.*온앤쿨, 킥루$/.test(procs[0].jobs[0].prompt)], ['base', true]);
  procs[0].say({ id: procs[0].jobs[0].id, text: '' });
  assert.equal(await done, '');
});

test('a missing program is explained, and the next try starts a new worker', async t => {
  const { speech, procs } = setup(t);
  const first = speech.transcribe(pcm);
  procs[0].stderr.emit('data', "ModuleNotFoundError: No module named 'faster_whisper'\n");
  procs[0].emit('exit', 1);
  await assert.rejects(first, /pip install faster-whisper/);
  const second = speech.transcribe(pcm);
  procs[1].emit('error', Object.assign(new Error('x'), { code: 'ENOENT' }));
  await assert.rejects(second, /파이썬이 없어/);
  const third = speech.transcribe(pcm);
  procs[2].say({ id: procs[2].jobs[0].id, error: 'boom' });
  await assert.rejects(third, /바꾸지 못했습니다/);
});

test('a stuck worker is stopped, but a first download gets more time', async t => {
  const { speech, procs, killed } = setup(t, { timeoutMs: 40 });
  await assert.rejects(speech.transcribe(pcm), /바빠/);
  assert.deepEqual(killed, [procs[0]]);
  const slow = speech.transcribe(pcm);
  procs[1].say({ download: true });
  await new Promise(r => setTimeout(r, 100));
  procs[1].say({ ready: true }, { id: procs[1].jobs[0].id, text: '받았다' });
  assert.equal(await slow, '받았다');
});

test('the worker is turned off after a rest, never in the middle of a job', async t => {
  const { speech, procs } = setup(t, { idleMs: 30 });
  const job = speech.transcribe(pcm);
  await new Promise(r => setTimeout(r, 80));
  assert.equal(procs[0].ended, undefined);
  procs[0].say({ id: procs[0].jobs[0].id, text: '끝' });
  await job;
  await new Promise(r => setTimeout(r, 80));
  assert.equal(procs[0].ended, true);
  speech.warm();
  assert.equal(procs.length, 2);
});

test('the server takes audio only from its own page and refuses odd input', async t => {
  let worker;
  loadExtension.speech = () => worker = fakeWorker('커밋해 줘');
  const app = await loadExtension();
  t.after(() => { delete loadExtension.speech; return app.close(); });
  const post = (body, headers = {}, url = '/api/speech') => fetch(app.url + url, { method: 'POST', body, headers }).then(async r => [r.status, await r.json()]);
  assert.equal((await post(pcm, { Origin: 'https://evil.example' }))[0], 403);
  assert.equal(worker, undefined);
  assert.deepEqual(await post('', {}, '/api/speech/warm'), [200, { ok: true }]);
  assert.deepEqual(await post(pcm), [200, { ok: true, text: '커밋해 줘' }]);
  assert.match((await post(Buffer.alloc(100)))[1].error, /너무 짧습니다/);
  assert.equal((await post(Buffer.alloc(32001)))[0], 400);
  const big = await post(Buffer.alloc(32000 * 131)).catch(() => [413]); // 다 받기 전에 끊어도 된다
  assert.equal(big[0], 413);
  assert.equal((await fetch(app.url + '/api/speech')).status, 405);
  assert.equal(worker.jobs.length, 1);
});
