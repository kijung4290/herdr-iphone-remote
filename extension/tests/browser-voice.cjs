// 음성 입력을 크롬과 사파리 엔진에서 확인한다. 기본은 가짜 일꾼이라 파이썬을 켜지 않는다.
// VOICE_WAV=<한국어 wav>를 주면 크롬의 가짜 마이크에 그 소리를 넣고 실제 Whisper까지 돌려 결과를 보여 준다.
const assert = require('node:assert/strict');
const path = require('path');
const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const { loadExtension } = require('./harness.cjs');

const heard = [];
let hold = false; // true면 letGo()를 부를 때까지 답하지 않는다
let held = [];
const letGo = () => { hold = false; held.forEach(f => f()); held = []; };
function fakeWorker() {
  const p = Object.assign(new EventEmitter(), { stdout: Object.assign(new EventEmitter(), { setEncoding() {} }), stderr: Object.assign(new EventEmitter(), { setEncoding() {} }) });
  let job;
  p.stdin = Object.assign(new EventEmitter(), {
    write(v) { if (typeof v === 'string') { job = JSON.parse(v); return; } const id = job.id; heard.push(v); const reply = () => p.stdout.emit('data', JSON.stringify({ id, text: '커밋해 줘' }) + '\n'); if (hold) held.push(reply); else setImmediate(reply); },
    end() {}
  });
  return p;
}
const shot = (page, name) => page.screenshot({ path: path.join(__dirname, 'artifacts', name + '.png') });

(async () => {
  const { chromium, webkit, devices } = require(process.env.PLAYWRIGHT_PATH);
  const wav = process.env.VOICE_WAV;
  loadExtension.speech = wav ? c => spawn(c.python, [path.join(__dirname, '..', 'speech-worker.py'), c.model], { windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' } }) : fakeWorker;
  const app = await loadExtension(async () => null);
  const term = app.vscode.window.createTerminal({ name: 'pwsh' });
  const chrome = () => chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(wav ? ['--use-file-for-fake-audio-capture=' + wav + '%noloop'] : [])] });
  try {
    for (const [name, launch] of [['chrome', chrome], ...(wav ? [] : [['safari', () => webkit.launch()]])]) {
      const browser = await launch();
      try {
        // 이 시험은 page.route로 응답을 바꾼다. 서비스 워커 복구는 browser-offline에서 따로 검증한다.
        const context = await browser.newContext({ serviceWorkers: 'block', ...devices['iPhone 13'], ...(name === 'chrome' ? { permissions: ['microphone'] } : {}) });
        const page = await context.newPage();
        const errors = []; page.on('pageerror', e => errors.push(e.message));
        // Windows용 WebKit에는 마이크도 소리 기능도 없어 흉내 낸다(16kHz로 못 푸는 기기인 척해 예비 길을 본다).
        // 아이폰이 자기 녹음을 푸는 것은 여기서 확인되지 않는다. 실기기로 본다.
        if (name === 'safari') await page.addInitScript(() => {
          window.OfflineAudioContext = class {
            constructor(c, l, rate) { if (rate < 44100) throw new DOMException('no', 'NotSupportedError'); }
            async decodeAudioData() { const data = Float32Array.from({ length: 88200 }, (_, i) => 0.3 * Math.sin(i / 20)); return { sampleRate: 44100, length: data.length, numberOfChannels: 2, getChannelData: () => data }; }
          };
          window.stopped = 0;
          const media = { getUserMedia: async () => { if (window.denyMic) throw new DOMException('no', 'NotAllowedError'); const t = { stop() { window.stopped++; } }; return { getTracks: () => [t], getAudioTracks: () => [t] }; } };
          Object.defineProperty(navigator, 'mediaDevices', { value: media, configurable: true });
          window.MediaRecorder = class { constructor() { this.state = 'inactive'; this.mimeType = 'audio/mp4'; } start() { this.state = 'recording'; } stop() { this.state = 'inactive'; setTimeout(() => { this.ondataavailable({ data: new Blob(['x']) }); this.onstop(); }, 20); } };
        });
        await page.goto(app.url);
        await page.waitForFunction(() => window.AgentWorkspaceUI && AgentWorkspaceUI.hasTarget);
        const mic = page.locator('#micBtn'), input = page.locator('#promptInput');
        const idle = () => page.waitForFunction(() => document.getElementById('voiceBar').hidden, null, { timeout: 60000 });
        await shot(page, 'voice-idle-' + name);
        if (wav) {
          await mic.tap();
          await page.waitForTimeout(Number(process.env.VOICE_MS || 10500));
          const from = Date.now();
          await mic.tap(); await idle();
          console.log(`${((Date.now() - from) / 1000).toFixed(1)}초:`, await input.inputValue());
          assert.ok(await input.inputValue());
          return;
        }
        // 말하고 → 멈추면 → 이미 쓴 글 뒤에 들어가고, 저절로 보내지 않는다
        await input.fill('확인했어.');
        await mic.tap();
        await page.waitForFunction(() => /듣는 중 0:01/.test(document.getElementById('voiceText').textContent));
        await shot(page, 'voice-rec-' + name);
        assert.equal(await mic.getAttribute('aria-label'), '말하기 끝내기');
        hold = true;
        await mic.tap();
        await page.waitForFunction(() => /바꾸는 중 0:0[1-9]/.test(document.getElementById('voiceText').textContent));
        assert.equal(await mic.isDisabled(), true);
        // 말한 뒤 다른 입력 대상으로 옮겨도 녹음은 시작한 작업에만 붙는다.
        await page.evaluate(() => setTarget('pc'));
        await input.fill('PC 창의 별도 초안');
        letGo(); await idle();
        assert.equal(await input.inputValue(), 'PC 창의 별도 초안');
        await page.evaluate(() => setTarget('term'));
        assert.equal(await input.inputValue(), '확인했어. 커밋해 줘 ');
        assert.equal(term.sent.length, 0);
        const seconds = heard.at(-1).length / 32000;
        assert.ok(name === 'safari' ? Math.abs(seconds - 2) < 0.05 : seconds > 0.8 && seconds < 4, name + ' ' + seconds);
        assert.ok(heard.at(-1).some(v => v), 'sound is not silent');
        // 취소하면 늦게 온 결과를 넣지 않고, 바로 다시 말할 수 있다
        hold = true;
        await mic.tap(); await page.waitForTimeout(600); await mic.tap();
        await page.waitForFunction(() => document.getElementById('voiceBar').dataset.phase === 'busy');
        for (let i = 0; i < 200 && !held.length; i++) await page.waitForTimeout(20);
        await page.locator('#voiceCancel').tap(); letGo();
        await mic.tap(); await page.waitForTimeout(500);
        await page.locator('#voiceCancel').tap(); await mic.tap(); await page.waitForTimeout(700); // 취소 직후 새 녹음이 살아 있다
        assert.equal(await page.locator('#voiceBar').getAttribute('data-phase'), 'rec');
        await mic.tap(); await idle();
        assert.equal(await input.inputValue(), '확인했어. 커밋해 줘 커밋해 줘 ');
        // 통신이 끊기면 녹음을 남겨 다시 보낸다
        await page.route('**/api/speech', r => r.abort());
        await mic.tap(); await page.waitForTimeout(600); await mic.tap();
        await page.locator('#voiceRetry').waitFor();
        await shot(page, 'voice-failed-' + name);
        await page.unroute('**/api/speech');
        await page.locator('#voiceRetry').tap(); await idle();
        assert.equal((await input.inputValue()).match(/커밋해 줘/g).length, 3);
        // 좁은 휴대폰에서도 버튼이 눌릴 만큼 크고 화면 밖으로 나가지 않는다
        await page.setViewportSize({ width: 320, height: 600 });
        await input.fill(''); await shot(page, 'voice-320-' + name);
        const box = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, input: document.getElementById('promptInput').clientWidth, send: document.getElementById('sendBtn').getBoundingClientRect().right }));
        assert.ok(box.over <= 0 && box.send <= 320 && box.input >= 70, JSON.stringify(box));
        if (name === 'safari') {
          assert.equal(await page.evaluate(() => window.stopped) >= 5, true); // 끝날 때마다 마이크를 놓는다
          await page.evaluate(() => { window.denyMic = true; });
          await mic.tap();
          await page.waitForFunction(() => document.getElementById('toast').textContent.includes('마이크를 허용'));
          assert.equal(await page.locator('#voiceBar').isVisible(), false);
        }
        assert.deepEqual(errors, []);
      } finally { await browser.close(); }
    }
  } finally { await app.close(); }
  console.log('Voice checks passed.');
})().then(() => process.exit(process.exitCode || 0), e => { console.error(e); process.exit(1); });
