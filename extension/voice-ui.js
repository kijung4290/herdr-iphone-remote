/* 음성 입력: 마이크를 누르고 말하면 PC가 글자로 바꿔 입력창에 넣는다. 보내기는 읽어 보고 직접 누른다.
   사파리의 음성 인식(webkitSpeechRecognition)은 홈 화면에 추가한 앱에서 동작하지 않아 녹음해서 보낸다. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const RATE = 16000, MAX_MS = 120000;
  const KEYBOARD = ' 아이폰 키보드의 마이크로는 말할 수 있습니다.';
  let phase = 'idle'; // idle → asking(마이크 허락) → rec(듣는 중) → busy(바꾸는 중) → idle 또는 failed(다시 보내기)
  let turn = 0;       // 취소한 뒤 늦게 도착한 결과를 버리기 위한 번호
  let destination;
  let recorder = null, stream = null, clock = null, control = null, startedAt = 0, unsent = null;

  function show(next, text) {
    phase = next;
    if (next !== 'rec' && next !== 'busy') clearInterval(clock);
    const on = next !== 'idle', live = next === 'asking' || next === 'rec' || next === 'busy';
    window.voiceBusy = on;
    keepAwake('voice', live);
    $('voiceBar').hidden = !on;
    $('voiceBar').dataset.phase = next;
    $('voiceText').textContent = text || '';
    $('voiceRetry').hidden = next !== 'failed';
    $('voiceCancel').textContent = next === 'failed' ? '지우기' : '취소';
    const mic = $('micBtn');
    mic.classList.toggle('on', next === 'rec');
    mic.disabled = next === 'asking' || next === 'busy';
    mic.setAttribute('aria-label', next === 'rec' ? '말하기 끝내기' : '음성으로 입력');
    mic.setAttribute('aria-pressed', String(next === 'rec'));
  }
  function release() { // 마이크를 놓아야 아이폰의 주황색 표시가 꺼진다
    if (stream) stream.getTracks().forEach(t => { t.onended = null; t.stop(); });
    stream = recorder = null;
  }
  function tick() {
    const ms = Date.now() - startedAt, s = Math.floor(ms / 1000), time = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    if (phase === 'busy') { $('voiceText').textContent = '글자로 바꾸는 중 ' + time + (s >= 8 ? ' · PC가 바쁘면 오래 걸려요' : ''); return; }
    $('voiceText').textContent = '듣는 중 ' + time + ' · 다 말하면 ■';
    if (ms >= MAX_MS) finish();
  }
  function run(next) { // 시간을 재며 보여 준다
    clearInterval(clock);
    startedAt = Date.now();
    show(next);
    tick();
    clock = setInterval(tick, 250);
  }

  async function begin() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { showToast('이 브라우저에서는 마이크를 쓸 수 없습니다.' + KEYBOARD); return; }
    const mine = ++turn;
    destination = promptDrafts.active;
    unsent = null;
    show('asking', '마이크를 켜는 중');
    fetch('/api/speech/warm', { method: 'POST' }).catch(() => {}); // 말하는 동안 PC가 준비한다
    let got;
    try {
      got = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (mine !== turn) { got.getTracks().forEach(t => t.stop()); return; }
      stream = got;
      const chunks = [], rec = recorder = new MediaRecorder(got);
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      // 취소했으면 이미 놓았다. 여기서 또 놓으면 그 사이 새로 켠 마이크가 꺼진다
      rec.onstop = () => { if (mine !== turn) return; release(); convert(mine, new Blob(chunks, { type: rec.mimeType })); };
      got.getAudioTracks()[0].onended = finish; // 전화가 오거나 마이크가 빠지면 그때까지 한 말을 살린다
      rec.start();
      run('rec');
    } catch (e) {
      if (mine !== turn) return;
      release();
      show('idle');
      showToast(e.name === 'NotAllowedError' ? '마이크가 막혀 있습니다. 아이폰 설정에서 이 앱(또는 Safari)의 마이크를 허용해 주세요.' : '마이크를 켜지 못했습니다.' + KEYBOARD);
    }
  }
  function finish() {
    if (phase !== 'rec') return;
    run('busy');
    if (recorder.state !== 'inactive') recorder.stop();
  }

  // 기기마다 다른 녹음 형식(mp4·webm)을 여기서 풀어 PC에는 늘 같은 모양(16kHz 모노 16비트)으로 보낸다
  async function decode(blob) {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    try { return await new Offline(1, 1, RATE).decodeAudioData(await blob.arrayBuffer()); } catch (_) {
      return new Offline(1, 1, 44100).decodeAudioData(await blob.arrayBuffer()); // 16kHz로 바로 못 푸는 기기
    }
  }
  async function toPcm(blob) {
    const audio = await decode(blob), step = audio.sampleRate / RATE, n = audio.numberOfChannels;
    const channels = Array.from({ length: n }, (_, i) => audio.getChannelData(i));
    const out = new Int16Array(Math.floor(audio.length / step));
    for (let i = 0; i < out.length; i++) {
      const from = Math.floor(i * step), to = Math.max(from + 1, Math.floor((i + 1) * step)); // 줄일 때는 그 구간의 평균
      let v = 0;
      for (const c of channels) for (let j = from; j < to; j++) v += c[j];
      out[i] = Math.max(-1, Math.min(1, v / n / (to - from))) * 32767;
    }
    return out;
  }
  async function convert(mine, blob) {
    try {
      const pcm = await toPcm(blob);
      if (mine !== turn) return;
      unsent = pcm;
    } catch (_) {
      if (mine === turn) { show('idle'); showToast('녹음을 읽지 못했습니다. 다시 말해 주세요.'); }
      return;
    }
    if (mine === turn) send(mine);
  }
  async function send(mine) {
    run('busy');
    const mineControl = control = new AbortController();
    let retry = true; // 통신이 끊겼으면 녹음을 남겨 다시 말하지 않게 한다
    try {
      const res = await fetch('/api/speech', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: unsent, signal: mineControl.signal });
      const data = await res.json();
      if (mine !== turn) return;
      retry = res.status >= 500;
      if (!res.ok || !data.ok) throw new Error(data.error || '음성을 글자로 바꾸지 못했습니다.');
      unsent = null;
      show('idle');
      if (data.text) {
        if (!insertPrompt(data.text, destination)) showToast('말한 내용을 처음 선택한 곳의 초안에 넣었어요.');
      }
      else showToast('말소리를 듣지 못했습니다. 다시 눌러 말해 주세요.');
    } catch (e) {
      if (mine !== turn) return;
      const text = e instanceof TypeError || e instanceof SyntaxError ? 'PC에 보내지 못했습니다.' : e.message;
      if (retry) show('failed', text);
      else { unsent = null; show('idle'); showToast(text); }
    }
  }
  function cancel() {
    turn++;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    release();
    if (control) control.abort();
    unsent = null;
    show('idle');
  }

  $('micBtn').onclick = () => { if (phase === 'rec') finish(); else if (phase === 'idle' || phase === 'failed') begin(); };
  $('voiceCancel').onclick = cancel;
  $('voiceRetry').onclick = () => { if (phase === 'failed' && unsent) send(++turn); };
  // 화면을 벗어나면 아이폰이 마이크를 끊는다. 거기까지 한 말을 바꿔 둔다.
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); });
})();
