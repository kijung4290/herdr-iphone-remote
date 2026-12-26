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

// iOS는 푸시를 받을 때마다 알림을 꼭 띄워야 한다(안 띄우면 구독이 끊긴다)
const SERVICE_WORKER_JS = `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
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
