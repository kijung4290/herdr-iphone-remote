'use strict';

const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');

// HTTP와 직접 조작(WebSocket), VS Code 폴백이 같은 검사를 쓴다.
const LOOPBACK = /^(127\.0\.0\.1|localhost)(:\d+)?$/i;
const TAILNET = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/;
const STATE_FILE = path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'state.json');

function readServeState() {
  try {
    const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8').replace(/^\uFEFF/, ''));
    if (TAILNET.test(state.padUrl) && /^[\da-f]{64}$/.test(state.loginSha256)) return state;
  } catch (_) {}
  return null;
}

function isAllowedRequest(headers, state) {
  if ('tailscale-funnel-request' in headers) return false;
  const site = headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return false;
  const host = String(headers.host || '').toLowerCase();
  const { origin } = headers;
  if (LOOPBACK.test(host)) {
    // PC에서 직접 온 요청과 Serve가 전달한 요청을 구별한다.
    if (['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'tailscale-user-login'].some(k => k in headers)) return false;
    return origin === undefined || origin === 'http://' + host;
  }
  const url = 'https://' + host.replace(/:443$/, '');
  if (!TAILNET.test(url) || (origin !== undefined && origin !== url)) return false;
  // Serve가 확인한 사용자가 이 PC와 같은 계정이어야 한다. 공유받은 사용자와 태그 기기는 제외한다.
  const login = headers['tailscale-user-login'];
  if (typeof login !== 'string' || !/^[!-~]+$/.test(login)) return false;
  if (state === undefined) state = readServeState();
  return state?.padUrl === url && createHash('sha256').update(login.toLowerCase()).digest('hex') === state.loginSha256;
}

// 다른 페이지가 이 화면을 액자처럼 끼워 넣고 누르게 하는 것(클릭재킹)과 파일 형식 추측을 막는다
function setSecurityHeaders(res) {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

const isLoopbackHost = headers => LOOPBACK.test(String(headers.host || ''));

module.exports = { isAllowedRequest, isLoopbackHost, readServeState, setSecurityHeaders };
