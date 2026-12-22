'use strict';

// 원격 서버(7788)로 온 요청이 내 PC·내 Tailscale 주소로 연 페이지에서 온 것인지 확인한다.
// Origin과 Host가 같은지만 보면, 공격자 도메인을 127.0.0.1로 돌리는 수법(DNS 리바인딩)에서 둘 다 공격자 주소라 통과한다.
// 그래서 Host 자체가 아는 주소인지 먼저 본다. ts.net 이름은 Tailscale만 정할 수 있어 127.0.0.1로 돌릴 수 없다.
const LOOPBACK = /^(127\.0\.0\.1|localhost)(:\d+)?$/i;
const TAILNET = /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(:443)?$/i;

function isAllowedRequest(headers) {
  const host = String(headers.host || '');
  if (!LOOPBACK.test(host) && !TAILNET.test(host)) return false;
  if (headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = headers.origin;
  return !origin || origin === `http://${host}` || origin === `https://${host}`;
}

module.exports = { isAllowedRequest };
