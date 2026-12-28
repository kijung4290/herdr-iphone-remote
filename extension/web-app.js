'use strict';

// 확장(extension.js)과 폴백 서버(standalone-server.js)가 함께 쓰는 웹앱 설정: 홈 화면 앱 정보, 알림 처리, 화면 판 번호
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');

const PWA_MANIFEST = JSON.stringify({
  name: '원격 제어',
  short_name: '원격 제어',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#000000',
  theme_color: '#000000',
  icons: [
    { src: '/icon-180.png', sizes: '180x180', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }
  ]
});

const WAITING_PAGE = `<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>PC 연결 대기 · Herdr</title>
<style>
:root{color-scheme:light dark;font:16px/1.6 system-ui,sans-serif;word-break:keep-all}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;background:#f3f6fb;color:#172844}
main{padding:26px;max-width:25rem}header{display:flex;align-items:center;gap:10px;font-size:18px;font-weight:700}
svg,button{background:#1c56b5;color:white;border-radius:11px}h1{font-size:24px;letter-spacing:-.6px;margin:24px 0 8px}
p{margin:0 0 20px;color:#465976}button{font:inherit;font-weight:600;min-height:48px;border:none;padding:10px 22px;width:100%;cursor:pointer}
button:disabled{opacity:.7}#status{font-size:14px;margin:12px 0 0;text-align:center;min-height:3.2em}
@media(prefers-color-scheme:dark){body{background:#101824;color:#f5f7fb}p{color:#bdcce1}}
</style>
<main>
<header><svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36"><path d="M10 12l6 6-6 6m9 0h7" fill="none" stroke="white" stroke-width="2" stroke-linecap="round"/></svg>Herdr</header>
<h1>PC 연결을 기다리고 있어요</h1>
<p>PC가 켜져 있고 두 기기의 Tailscale이 연결되어 있는지 확인해 주세요. PC가 응답하면 원격 화면이 자동으로 열립니다.</p>
<button id="check">지금 다시 연결</button>
<p role="status" id="status"></p>
</main>
<script>
const button = document.getElementById('check'), message = document.getElementById('status');
let timer;
async function check() {
  if (button.disabled) return;
  clearTimeout(timer);
  if (document.hidden) return;
  button.disabled = true;
  message.textContent = 'PC 응답 확인 중…';
  const control = new AbortController();
  const limit = setTimeout(() => control.abort(), 4500);
  try {
    const r = await fetch('/api/health', { method: 'HEAD', cache: 'no-store', redirect: 'error', signal: control.signal });
    if (r.status === 204 && r.headers.get('X-Herdr-Remote') === '1') { location.reload(); return; }
    if (r.status === 403) {
      message.textContent = '접속 주소와 두 기기의 Tailscale 계정을 확인하세요.';
      return;
    }
  } catch (_) {} finally { clearTimeout(limit); button.disabled = false; }
  message.textContent = '아직 응답이 없어요. 5초 뒤 다시 확인합니다.';
  timer = setTimeout(check, 5000);
}
button.onclick = check;
window.addEventListener('online', check);
document.addEventListener('visibilitychange', check);
check();
</script></html>`;

// iOS는 푸시를 받을 때마다 알림을 꼭 띄워야 한다(안 띄우면 구독이 끊긴다)
const SERVICE_WORKER_JS = `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
// 이전에 열어 본 기기에서 첫 화면을 받지 못하면 대기 화면만 보여 준다.
// 사용자 화면이나 API 응답은 저장하지 않고, 동작 요청은 재전송하지 않는다.
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname !== '/') return;
  event.respondWith((async () => {
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), 10000);
    try {
      const response = await fetch(request, { signal: control.signal });
      if (![502, 503, 504].includes(response.status)) return response;
    } catch (_) {} finally { clearTimeout(timer); }
    return new Response(${JSON.stringify(WAITING_PAGE)}, { status: 503, headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"
    } });
  })());
});
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || '원격 제어', {
    body: d.body || '',
    tag: d.tag || undefined,
    icon: '/icon-180.png',
    badge: '/icon-180.png',
    data: { url: /^\\/#(send|task=[\\w%.-]{1,150})$/.test(d.url || '') ? d.url : '/' }
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    for (const w of wins) { if ('focus' in w) { w.postMessage({ open: url }); return w.focus(); } }
    return self.clients.openWindow(url);
  }));
});
`;

// 화면 파일로 만든 판 번호. 열어 둔 화면이 자기 번호와 다르면 새 버전이 나온 것이므로 스스로 새로고침한다.
const PAGE_FILES = ['mobile-page.js', 'page-kit.js', 'clip-ui.js', 'voice-ui.js', 'workspace-ui.js', 'workspace-ui.css', 'transfer-ui.js', 'live-ui.js', 'live-ui.css'];
function pageBuild(dir = __dirname, platform = 'vscode') {
  const hash = createHash('sha1');
  if (platform !== 'vscode') hash.update(platform);
  for (const name of PAGE_FILES) { try { hash.update(fs.readFileSync(path.join(dir, name))); } catch (_) {} }
  return hash.digest('hex').slice(0, 12);
}

// 화면은 VS Code 방식과 Herdr 방식이 함께 쓴다. Herdr로 돌 때는 안내 글의 VS Code를 Herdr로 바꾼다.
function uiText(text, platform) {
  if (platform !== 'herdr') return text;
  return text.replace(/VS Code를 다시 켜면 고정한/g, 'PC를 다시 켜면 고정한')
    .replace(/VS Code(·|와 |나 )Herdr/g, 'Herdr')
    .replace(/VS Code/g, 'Herdr');
}

// 화면 사진을 보낸다. 휴대폰이 이미 가진 사진(tag)과 같으면 내용 없이 204만 보내 데이터를 아낀다.
function sendScreenshot(res, b64, known) {
  if (!b64) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ image: null }));
    return;
  }
  const tag = createHash('sha1').update(b64).digest('hex').slice(0, 16);
  if (known === tag) { res.writeHead(204, { 'X-Tag': tag }); res.end(); return; }
  const image = Buffer.from(b64, 'base64');
  res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': image.length, 'X-Tag': tag });
  res.end(image);
}

module.exports = { PWA_MANIFEST, SERVICE_WORKER_JS, pageBuild, uiText, sendScreenshot };
