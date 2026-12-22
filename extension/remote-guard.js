'use strict';

// 원격 서버(7788)로 온 요청이 내 PC·내 Tailscale 주소로 연 페이지에서 온 것인지 확인한다.
// Origin과 Host가 같은지만 보면, 공격자 도메인을 127.0.0.1로 돌리는 수법(DNS 리바인딩)에서 둘 다 공격자 주소라 통과한다.
// 그래서 Host 자체가 아는 주소인지 먼저 본다. ts.net 이름은 Tailscale만 정할 수 있어 127.0.0.1로 돌릴 수 없다.
const LOOPBACK = /^(127\.0\.0\.1|localhost)(:\d+)?$/i;
const TAILNET = /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(:443)?$/i;

function isAllowedRequest(headers) {
  const host = String(headers.host || '');
  if (!LOOPBACK.test(host) && !TAILNET.test(host)) return false;
  // Funnel(인터넷 전체 공개)로 들어온 요청에는 Tailscale이 이 헤더를 붙인다. 실수로 Funnel을 켜도 원격 제어는 열리지 않게 한다.
  if (headers['tailscale-funnel-request']) return false;
  // 같은 PC의 다른 포트(예: 8443)에서 연 페이지는 same-site로 온다. 내 페이지(same-origin)와 직접 연 주소(none)만 받는다.
  if (headers['sec-fetch-site'] === 'cross-site' || headers['sec-fetch-site'] === 'same-site') return false;
  const origin = headers.origin;
  return !origin || origin === `http://${host}` || origin === `https://${host}`;
}

// 다른 페이지가 이 화면을 액자처럼 끼워 넣고 누르게 하는 것(클릭재킹)과 파일 형식 추측을 막는다
function setSecurityHeaders(res) {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

const isLoopbackHost = headers => LOOPBACK.test(String(headers.host || ''));

module.exports = { isAllowedRequest, isLoopbackHost, setSecurityHeaders };
