'use strict';

// build: 이 화면의 판 번호 (web-app.js의 pageBuild)
function getIphoneWebAppHtml(build = '') {
  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="apple-mobile-web-app-title" content="원격 제어">
  <meta name="theme-color" content="#202227" media="(prefers-color-scheme: dark)">
  <meta name="theme-color" content="#f6f7f9" media="(prefers-color-scheme: light)">
  <title>AI 작업실 · 원격 제어</title>
  <link rel="stylesheet" href="/workspace-ui.css">
  <link rel="stylesheet" href="/live-ui.css">
  <script>window.PAGE_BUILD = '${build}';</script>
  <script src="/page-kit.js"></script>
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="apple-touch-icon" href="/icon-180.png">
  <style>
    /* 흑연과 실버 바탕에 선택 상태와 주요 동작을 파란색으로 표시한다. */
    :root {
      color-scheme: dark;
      --bg: #202227;
      --grouped: #2a2d33;
      --field-bg: #22252a;
      --fill: #353840;
      --thumb: #494d57;
      --sep: #484c56;
      --edge-light: rgba(255, 255, 255, 0.10);
      --label: #f1f3f6;
      --label-2: #c0c6d0;
      --label-3: #a4adbc;
      --bar: #222b3a;
      --blue: #9bc2ff;
      --accent-fill: #2c3d59;
      --accent-stroke: #56729a;
      --action-bg: #2255ab;
      --action: linear-gradient(180deg, #2c66bf, var(--action-bg));
      --green: #8bd5a4;
      --red: #ff9a9f;
      --orange: #efbd7b;
      --shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
      --panel-shadow: 0 12px 30px rgba(0, 0, 0, 0.26);
      --dialog-shadow: 0 20px 64px rgba(0, 0, 0, 0.52);
    }
    @media (prefers-color-scheme: light) {
      :root {
        color-scheme: light;
        --bg: #f1f5fa;
        --grouped: #ffffff;
        --field-bg: #ffffff;
        --fill: #e7eaf0;
        --thumb: #ffffff;
        --sep: #cdd3dd;
        --edge-light: rgba(255, 255, 255, 0.94);
        --label: #15243b;
        --label-2: #515b6a;
        --label-3: #5d687a;
        --bar: #f8fafe;
        --blue: #1756ca;
        --accent-fill: #e2ebfb;
        --accent-stroke: #a5bee6;
        --action-bg: #1a50a4;
        --action: linear-gradient(180deg, #2866c8, var(--action-bg));
        --green: #087760;
        --red: #b62d40;
        --orange: #865019;
        --shadow: 0 1px 3px rgba(45, 55, 78, 0.15);
        --panel-shadow: 0 12px 30px rgba(51, 63, 91, 0.13);
        --dialog-shadow: 0 20px 64px rgba(33, 46, 74, 0.27);
      }
    }

    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    html { -webkit-text-size-adjust: 100%; }
    body {
      --gutter-l: max(10px, env(safe-area-inset-left));
      --gutter-r: max(10px, env(safe-area-inset-right));
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
      font-size: 15px; line-height: 1.35; letter-spacing: -0.01em;
      background: var(--bg); color: var(--label);
      padding: 0 var(--gutter-r) calc(28px + env(safe-area-inset-bottom)) var(--gutter-l);
      min-height: 100vh;
    }
    button {
      font: inherit; color: inherit; background: none; border: 0;
      cursor: pointer; touch-action: manipulation;
      -webkit-user-select: none; user-select: none;
      transition: opacity 0.15s ease, transform 0.15s ease, background-color 0.2s ease;
    }
    button:active { opacity: 0.55; }
    button:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }

    /* 스크롤 중에도 PC 이름과 연결 상태가 선명하게 보이도록 배경을 채운다. */
    .nav {
      position: sticky; top: 0; z-index: 20;
      margin: 0 calc(-1 * var(--gutter-r)) 0 calc(-1 * var(--gutter-l));
      padding: calc(6px + env(safe-area-inset-top)) var(--gutter-r) 8px var(--gutter-l);
      background: var(--bar);
      border-bottom: 1px solid var(--sep);
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
    }
    .nav-left { min-width: 0; display: flex; align-items: center; gap: 9px; flex: 1; }
    .nav-brand { width: 34px; height: 34px; flex: none; color: white; background: var(--action); border-radius: 10px; padding: 6px; }
    .nav h1 { font-size: 18px; font-weight: 720; line-height: 1.15; letter-spacing: -.035em; }
    .nav-caption { min-width: 0; }
    .nav-caption h1 { white-space: nowrap; }
    #draftsBtn:not([hidden]) { display: grid; place-items: center; flex: none; min-width: 48px; min-height: 44px; font-size: 13px; font-weight: 650; color: var(--blue); border-radius: 10px; background: var(--accent-fill); padding-inline: 7px; }
    .nav-left:has(#reconnect:not([hidden])) .nav-brand { display: none; }
    #reconnect:not([hidden]) { display: grid; place-items: center; flex: none; width: 44px; height: 44px; color: var(--red); background: var(--fill); border-radius: 11px; }
    @media (max-width: 380px) {
      .nav:has(#draftsBtn:not([hidden])) .nav-brand { display: none; }
      .nav:has(#draftsBtn:not([hidden])) .nav-left:has(#reconnect:not([hidden])) .status { font-size: 11px; color: var(--red); font-weight: 600; }
      .nav:has(#draftsBtn:not([hidden])) .dot.off { display: none; }
      .nav:has(#draftsBtn:not([hidden])) .nav-left:has(#reconnect:not([hidden])) { gap: 4px; }
      .nav:has(#draftsBtn:not([hidden])) #draftsBtn { font-size: 12px; padding-inline: 4px; }
    }
    #draftList { overflow-y: auto; min-height: 0; }
    #draftList section { padding: 12px 4px 0; border-top: 1px solid var(--sep); font-size: 14px; overflow-wrap: anywhere; }
    #draftList p { margin: 5px 0 8px; max-height: 6em; overflow: auto; line-height: 1.5; white-space: pre-wrap; color: var(--label-2); user-select: text; -webkit-user-select: text; }
    #draftList button:first-of-type { background: var(--accent-fill); }
    #draftList button:last-child { color: var(--red); float: right; }
    #draftFeedback:empty { display: none; }
    #draftFeedback { font-size: 13px; color: var(--blue); }
    #statusText { text-overflow: ellipsis; overflow: hidden; }
    .status { display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--label-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--label-3); flex: none; }
    .dot.live { background: var(--green); animation: pulse 2s ease-in-out infinite; }
    .dot.off { background: var(--red); }
    @keyframes pulse { 50% { opacity: 0.35; } }
    .nav-actions { display: flex; gap: 6px; flex: none; }
    .icon-btn {
      width: 44px; height: 44px; border-radius: 12px;
      display: grid; place-items: center;
      background: var(--fill); color: var(--blue);
    }
    .icon-btn.on { background: var(--accent-fill); color: var(--blue); box-shadow: inset 0 0 0 1px var(--accent-stroke); }
    .icon-btn svg { width: 17px; height: 17px; }

    /* 세그먼트 컨트롤 */
    .segmented {
      display: flex; padding: 2px; border-radius: 9px; background: var(--fill);
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.07);
    }
    .segmented button {
      flex: 1; min-width: 0; padding: 7px 4px; border-radius: 7px;
      font-size: 13px; font-weight: 500; white-space: nowrap;
    }
    .segmented button.on { background: var(--thumb); color: var(--blue); font-weight: 600; box-shadow: var(--shadow); }
    .segmented button:active { opacity: 1; transform: scale(0.96); }

    .screen-switch { display: flex; align-items: stretch; gap: 8px; }
    #screenSeg { flex: 1; min-width: 0; }
    .stack { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }

    /* 원격 화면: 좌우 여백을 줄이고 높이를 키워 시원하게 표시 */
    .viewer {
      position: relative; width: calc(100% + var(--gutter-l) + var(--gutter-r) - 8px);
      margin-left: calc(-0.5 * (var(--gutter-l) + var(--gutter-r) - 8px));
      min-height: 295px; max-height: 58vh;
      border-radius: 14px; overflow: auto;
      background: #15181e;
      box-shadow: 0 0 0 1px var(--sep), 0 1px 0 1px var(--edge-light), var(--panel-shadow);
      -webkit-overflow-scrolling: touch; scrollbar-width: none;
    }
    .viewer::-webkit-scrollbar { display: none; }
    /* manipulation: 더블탭 확대 판정을 기다리지 않고 탭을 바로 클릭으로 보낸다 (스크롤·핀치는 유지) */
    .img-container {
      position: relative; width: 100%; display: inline-block; vertical-align: top;
      touch-action: manipulation; cursor: pointer;
      -webkit-touch-callout: none; -webkit-user-select: none; user-select: none;
    }
    .img-container img {
      width: 100%; height: auto; display: block;
      -webkit-touch-callout: none; -webkit-user-drag: none; pointer-events: none;
    }
    .img-container img:not([src]) { display: none; }
    .img-container.is-drag-mode { touch-action: none; cursor: grab; }
    .img-container.is-dragging { cursor: grabbing; }
    .drag-track {
      position: absolute; z-index: 6; height: 2px; pointer-events: none;
      background: #64b5ff; box-shadow: 0 0 0 1px #182f48;
      transform-origin: left center;
    }
    .drag-track::before, .drag-track::after {
      content: ''; position: absolute; top: 50%; width: 8px; height: 8px;
      border: 2px solid #fff; border-radius: 50%; background: #0a84ff;
      transform: translate(-50%, -50%);
    }
    .drag-track::after { left: 100%; }
    .placeholder {
      position: absolute; inset: 0; display: flex; flex-direction: column;
      align-items: center; justify-content: center; gap: 10px;
      font-size: 13px; color: rgba(235, 235, 245, 0.6); pointer-events: none;
    }
    .placeholder.hidden, .placeholder.failed .spinner { display: none; }
    .viewer:has(.placeholder.failed:not(.hidden)) { overflow: hidden; }
    .placeholder:not(.hidden) { z-index: 7; background: #15181e; color: #f1f5fa; pointer-events: auto; }
    .placeholder button { min-height: 44px; padding: 0 16px; border-radius: 10px; background: #e2ebfb; color: #1559b4; font-weight: 650; }
    .spinner {
      width: 22px; height: 22px; border-radius: 50%;
      border: 2.5px solid rgba(235, 235, 245, 0.18); border-top-color: rgba(235, 235, 245, 0.75);
      animation: spin 0.9s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .tap-ripple {
      position: absolute; width: 34px; height: 34px; margin: -17px 0 0 -17px;
      border-radius: 50%; pointer-events: none; display: none;
      background: rgba(10, 132, 255, 0.35); border: 2px solid rgba(255, 255, 255, 0.9);
      animation: ripple 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) forwards;
    }
    @keyframes ripple {
      0% { transform: scale(0.3); opacity: 1; }
      100% { transform: scale(1.6); opacity: 0; }
    }
    .sel-pin {
      position: absolute; z-index: 6; display: none; pointer-events: none;
      transform: translate(-50%, -100%);
      padding: 3px 7px; border-radius: 999px; font-size: 11px; font-weight: 700;
      background: var(--action-bg); color: #fff;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45), 0 0 0 1.5px #fff;
    }
    .sel-pin::after {
      content: ''; position: absolute; left: 50%; bottom: -5px; transform: translateX(-50%);
      border-width: 5px 5px 0; border-style: solid; border-color: var(--action-bg) transparent transparent;
    }

    .toolbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    #clickSeg { flex: 0 0 100%; }
    #clickSeg button, #screenSeg button, #zoomSeg button { min-height: 44px; }
    #clickSeg [data-v="drag"].on, .fs-btn.drag-on { background: var(--action); color: #fff; }
    .toolbar #zoomSeg { flex: none; }
    #zoomSeg button { flex: none; min-width: 44px; padding-inline: 6px; }
    .toolbar .icon-btn { flex: none; }
    .screen-hint { flex: 1; margin: 0 2px; font-size: 11px; line-height: 1.45; color: var(--label-2); }

    /* 원격 화면을 길게 눌렀을 때 여는 조작 메뉴 */
    .lp-backdrop {
      position: fixed; inset: 0; z-index: 60; display: none;
      background: rgba(0, 0, 0, 0.25);
    }
    .lp-backdrop.open { display: block; }
    .lp-menu {
      position: fixed; z-index: 61; display: none;
      width: min(370px, calc(100vw - 16px));
      padding: 7px; border-radius: 15px;
      background: rgba(28, 28, 30, 0.94); color: #fff;
      -webkit-backdrop-filter: saturate(180%) blur(20px); backdrop-filter: saturate(180%) blur(20px);
      box-shadow: 0 0 0 0.5px rgba(255, 255, 255, 0.18), 0 12px 32px rgba(0, 0, 0, 0.55);
      flex-direction: column; gap: 6px; white-space: nowrap;
    }
    .lp-menu.open { display: flex; animation: lpPop 0.16s cubic-bezier(0.2, 0.9, 0.3, 1) forwards; }
    .lp-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; }
    .lp-row.modes { grid-template-columns: repeat(5, minmax(0, 1fr)); }
    .lp-sep { height: 0.5px; background: rgba(255, 255, 255, 0.14); margin: 1px 2px; }
    @keyframes lpPop {
      0% { opacity: 0; transform: scale(0.96); }
      100% { opacity: 1; transform: scale(1); }
    }
    .lp-btn {
      min-height: 44px; padding: 5px 2px; border-radius: 10px; font-size: 12px; font-weight: 600;
      color: rgba(235, 235, 245, 0.9); background: rgba(118, 118, 128, 0.26);
      display: flex; flex-direction: column; align-items: center; gap: 2px;
    }
    .lp-btn small { font-size: 10px; font-weight: 400; color: rgba(235, 235, 245, 0.58); }
    .lp-btn.on { background: var(--action); color: #fff; }
    .lp-btn.on small { color: rgba(255, 255, 255, 0.85); }
    .lp-btn.act { background: rgba(10, 132, 255, 0.22); color: #64d2ff; }
    @media (prefers-reduced-motion: reduce) { .lp-menu.open { animation: none; } }

    /* 전체화면: 아이폰 사파리는 요소 전체화면 API가 없어 화면 영역을 화면 가득 덮는 방식으로 띄운다 */
    body.fs { overflow: hidden; }
    body.fs .viewer {
      position: fixed; inset: 0; z-index: 50; width: auto; min-height: 0; max-height: none; margin: 0;
      border-radius: 0; box-shadow: none; background: #000;
      overflow: auto;
      padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
    }
    /* 맞춤: 화면 전체가 한 번에 보이게 줄인다. 클릭 좌표 계산이 맞도록 이미지 상자 = 실제 그림 크기 */
    body.fs .viewer.fit:not(.text-mode) { display: flex; align-items: center; justify-content: center; }
    body.fs .viewer.fit .img-container { width: auto; }
    body.fs .viewer.fit .img-container img {
      width: auto;
      max-width: calc(100vw - env(safe-area-inset-left) - env(safe-area-inset-right));
      max-height: calc(100vh - env(safe-area-inset-top) - env(safe-area-inset-bottom));
      max-height: calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom));
    }
    /* 손잡이의 상대 위치를 보관해 회전하거나 키보드가 열려도 창을 화면 안에 둔다. */
    .float-area {
      position: absolute; inset: max(6px,env(safe-area-inset-top)) max(6px,env(safe-area-inset-right))
        max(6px,env(safe-area-inset-bottom)) max(6px,env(safe-area-inset-left));
      pointer-events: none;
    }
    .float-area .float-box {
      position: absolute; left: var(--fx,50%); top: var(--fy,100%);
      transform: translate(calc(-1 * var(--fx,50%)), calc(-1 * var(--fy,100%)));
      pointer-events: auto; max-height: 100%; width: min(344px,100%);
      overflow: auto; overscroll-behavior: contain; scrollbar-width: none; border-radius: 16px;
      background: rgba(28,30,36,.96); color: #fff;
      box-shadow: 0 0 0 1px #ffffff30, 0 5px 22px #0004;
    }
    .float-grip, .float-reveal {
      display: grid; place-items: center; flex: none; width: 44px; height: 44px;
      border-radius: 10px; background: #ffffff14; color: #e6edff; cursor: grab;
      touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
    }
    .float-grip:active, .float-reveal:active { cursor: grabbing; background: #1756ca; }
    .float-grip::before {
      content: ""; width: 16px; height: 24px;
      background: radial-gradient(circle, currentColor 1.65px, transparent 2px) 0 0 / 8px 8px;
    }
    .float-reveal { display: none; }
    .float-area.folded .float-box { width: 46px; border-radius: 50%; }
    .float-area.folded .float-reveal { display: grid; width: 46px; height: 46px; }
    .float-area.folded .float-box > :not(.float-reveal) { display: none !important; }
    .float-reveal svg { width: 20px; height: 20px; }
    #fsLayer { display: none; }
    body.fs #fsLayer { display: block; position: fixed; z-index: 55; top: var(--fs-top,0px); left: 0; transform-origin: top left; pointer-events: none; }
    body.fs .viewer.text-mode {
      top: var(--fs-top,0px); bottom: auto; background: #fff; height: var(--fs-height,100dvh);
    }
    body.fs .viewer.text-mode .term-text { padding-bottom: calc(18px + var(--fs-cover,0px)); }
    .fs-bar { display: grid; gap: 6px; padding: 6px; }
    #fsPanel:focus-within { scroll-padding-block: 6px; }
    .fs-bar.reading .fs-mouse, .fs-bar:not(.reading) .fs-read { display: none; }
    .fs-row { display: flex; gap: 4px; align-items: center; }
    .fs-bar .segmented { flex: 1; background: #ffffff15; }
    .fs-bar .segmented button { min-height: 44px; padding-inline: 1px; color: #e1e6f1; font-size: 12px; }
    .fs-bar .segmented button.on { background: #495875; color: #fff; }
    .fs-btn {
      flex: 1; min-width: 44px; min-height: 44px; border-radius: 9px; font-size: 12px; font-weight: 600;
      background: #ffffff19; color: #fff; white-space: nowrap;
    }
    .fs-btn.close, #fsHide { flex: none; width: 46px; }
    #fsCompose { background: var(--action); }
    #fsCompose[aria-expanded=true] { background: #dce8ff; color: #093e96; }
    body.fs #fsPanel.editing .dock {
      display: grid; position: static; color: var(--label); background: var(--bg); padding: 6px;
    }
    #fsPanel .dock-compose, #fsPanel .dock-top { gap: 4px; }
    #fsPanel .dock .field { gap: 0; }
    #fsPanel .dock-target b { display: none; }
    #fsPanel .dock .segmented button { padding-inline: 6px; }
    @media (orientation:landscape) and (min-width:560px) and (max-height:520px) {
      #fsArea:not(.folded) #fsPanel { width: min(620px,100%); }
      .fs-bar { grid-template-columns: 1.1fr 1fr; }
    }

    /* 도구 묶음 */
    .group-title {
      font-size: 12px; font-weight: 600; color: var(--label-2); text-transform: uppercase;
      margin: 16px 8px 6px;
    }
    .card { background: var(--grouped); border-radius: 12px; padding: 12px; box-shadow: inset 0 0 0 1px var(--sep); }

    /* 직관적인 하단/중단 메뉴 탭 바 */
    .menu-tabs {
      display: grid; grid-auto-flow: column; grid-auto-columns: minmax(44px, 1fr); gap: 4px; overflow-x: auto; scrollbar-width: none;
      margin-top: 12px; padding: 4px; border-radius: 12px; background: var(--grouped);
      box-shadow: inset 0 1px 0 var(--edge-light), 0 0 0 1px var(--sep), var(--shadow);
    }
    .menu-tab {
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
      white-space: nowrap; padding: 8px 2px; border-radius: 9px; font-size: 12px; font-weight: 600; color: var(--label-2);
    }
    .menu-tab svg { width: 18px; height: 18px; }
    .menu-tab.on { background: var(--accent-fill); color: var(--blue); box-shadow: inset 0 0 0 1px var(--accent-stroke); }
    .menu-tab:active { opacity: .75; background: var(--accent-fill); }
    .tab-pane { display: none; }
    .tools-panel { container-type: inline-size; min-width: 0; }
    @container (max-width: 345px) {
      #workspaceRoot .ws-heading { flex-direction: column; align-items: stretch; gap: 8px; }
      #workspaceRoot .ws-eyebrow { display: none; }
      #workspaceRoot .ws-head-actions button { flex: 1; }
      #workspaceRoot .ws-task-actions { justify-content: space-between; column-gap: 4px; padding-inline: 6px; }
      .menu-tab { font-size: 11.5px; }
    }
    .tab-pane.on { display: block; }

    /* 옮기기 탭 */
    .tf-bar { display: flex; align-items: center; gap: 8px; margin: 10px 0; }
    .tf-path { flex: 1; min-width: 0; font-size: 13px; line-height: 1.4; color: var(--label-2); overflow-wrap: anywhere; }
    .tf-bar .clip-btn { flex: none; min-width: 48px; padding-inline: 12px; }
    /* 뒤에 나오는 .list의 overflow: hidden보다 우선해야 스크롤된다 */
    .list.tf-list { max-height: max(240px, 46dvh); overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
    #tfTap { width: 100%; margin: 10px 0 0; white-space: normal; }
    #tfTap[aria-pressed="true"] { background: var(--action); color: #fff; }
    .tf-row { display: flex; align-items: stretch; }
    .tf-check { flex: none; display: grid; place-items: center; width: 48px; min-height: 48px; }
    .tf-check input, .tf-select input { width: 20px; height: 20px; margin: 0; accent-color: var(--action); }
    .tf-open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; padding-right: 14px; text-align: left; }
    .tf-open:disabled { opacity: 0.55; }
    .tf-select { display: flex; align-items: center; gap: 8px; margin: 10px 0; }
    .tf-select label { flex: 1; min-width: 0; min-height: 44px; display: flex; align-items: center; gap: 14px; padding-left: 14px; font-size: 13.5px; line-height: 1.4; }
    .tf-select .clip-btn { flex: none; padding-inline: 16px; }
    .tf-select .clip-btn:disabled { opacity: 0.5; }
    .menu-tab { position: relative; }
    .tf-badge { position: absolute; top: 3px; left: calc(50% + 11px); min-width: 18px; padding: 1px 5px; border-radius: 999px; background: var(--action); color: #fff; font-size: 11px; line-height: 16px; text-align: center; }
    .tf-badge[hidden] { display: none; }
    .tf-row + .tf-row { box-shadow: inset 0 0.5px 0 var(--sep); }
    .tf-icon { flex: none; }
    .tf-name { flex: 1; min-width: 0; padding: 8px 0; font-size: 14.5px; line-height: 1.35; overflow-wrap: anywhere; }
    .tf-size { flex: none; font-size: 12px; color: var(--label-2); }
    .tf-empty { padding: 18px 16px; font-size: 14px; color: var(--label-2); }
    .tf-status { min-height: 20px; margin: 8px 2px; font-size: 13px; line-height: 1.5; color: var(--label-2); overflow-wrap: anywhere; }
    .tf-status.bad { color: var(--red); }
    .tf-pick { margin: 10px 0; }
    .tf-pick strong { display: block; font-size: 15px; overflow-wrap: anywhere; }
    .tf-pick .clip-bar { margin-top: 10px; }
    .tf-pick a.clip-btn { display: grid; place-items: center; text-decoration: none; }
    .tf-text { width: 100%; min-height: 96px; margin-bottom: 8px; padding: 10px 12px; border: 0; border-radius: 10px; background: var(--field-bg); color: var(--label); font: inherit; font-size: 16px; resize: vertical; -webkit-user-select: text; user-select: text; }
    #pane-send [hidden] { display: none; }
    .clip-btn.clear.danger { color: var(--red); }
    .clip-btn:disabled { opacity: 0.5; }
    .clip-wide { width: 100%; margin-top: 8px; }
    .clip-list { max-height: max(260px, 52dvh); overflow-y: auto; overscroll-behavior: contain; }
    .clip-item + .clip-item { box-shadow: inset 0 0.5px 0 var(--sep); }
    .clip-item .clip-bar { padding: 0 0 12px; }
    .clip-main { width: 100%; padding: 11px 0; text-align: left; }
    .clip-text { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; font-size: 14.5px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
    .clip-item.open .clip-text { display: block; max-height: 40dvh; overflow-y: auto; -webkit-user-select: text; user-select: text; }
    .clip-meta { display: block; margin-top: 4px; font-size: 12px; color: var(--label-2); }
    .clip-foot { margin-top: 10px; }
    #tfDirection { margin: 12px 0 10px; }
    #tfDirection button { min-height: 44px; }
    .tf-relay { display: flex; align-items: center; gap: 12px; min-height: 48px; margin-top: 10px; font-size: 14px; line-height: 1.4; }
    .tf-relay input { flex: none; width: 20px; height: 20px; margin: 0; accent-color: var(--action); }
    .tf-relay small { display: block; font-size: 12px; color: var(--label-2); }
    .tf-dest { display: flex; align-items: center; gap: 12px; font-size: 14px; }
    .tf-dest span { flex: none; }
    .tf-dest select { flex: 1; min-width: 0; min-height: 44px; padding: 0 12px; border: 0; border-radius: 10px; background: var(--fill); color: var(--label); font: inherit; font-size: 16px; }
    .tf-progress { width: 100%; height: 8px; margin-top: 12px; accent-color: var(--blue); }
    #tfCancel { color: var(--red); }
    body.tf-dropping #tfDrop { outline: 2px dashed var(--blue); outline-offset: 3px; }

    /* 자주 쓰는 명령어 (Quick Commands 그리드) */
    .cmd-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .cmd-btn {
      display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px;
      padding: 10px 11px; border-radius: 10px; background: var(--fill); text-align: left;
      min-height: 54px;
    }
    .cmd-btn:active { opacity: 1; transform: scale(0.95); background: var(--thumb); }
    .cmd-btn code {
      font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
      font-size: 13px; font-weight: 700; color: var(--blue);
    }
    .cmd-btn.warn code { color: var(--orange); }
    .cmd-btn.danger code { color: var(--red); }
    .cmd-btn span { font-size: 11.5px; color: var(--label-2); font-weight: 500; }

    /* 사용자 정의 자주 쓰는 명령어 칩 */
    .custom-cmds { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 10px; }
    .custom-chip { display: flex; align-items: stretch; min-width: 0; max-width: 100%; background: var(--fill); border-radius: 11px; }
    .custom-chip button { min-width: 44px; min-height: 44px; padding: 6px 12px; font: 600 14px ui-monospace, monospace; color: var(--blue); overflow-wrap: anywhere; }
    .custom-chip .del { flex: none; cursor: pointer; border-left: 1px solid var(--sep); color: var(--red); font: 20px system-ui; }
    .add-cmd-row input, .add-cmd-row button, .chip { min-height: 44px; }
    .add-cmd-row input::placeholder { color: var(--label-2); }
    .add-cmd-row input:focus { outline: 2px solid var(--blue); }
    .add-cmd-row { display: flex; gap: 6px; margin-top: 10px; }
    .add-cmd-row input {
      flex: 1; min-width: 0; border: 0; outline: none; border-radius: 10px;
      padding: 8px 12px; background: var(--bg); color: var(--label); font: inherit; font-size: 16px;
      box-shadow: inset 0 0 0 0.5px var(--sep);
    }
    .add-cmd-row button {
      padding: 0 13px; border-radius: 10px; background: var(--fill); color: var(--blue);
      font-size: 13px; font-weight: 600; white-space: nowrap;
    }

    /* 터미널 탭 */
    .chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding: 1px; }
    .chips::-webkit-scrollbar { display: none; }
    .chip {
      flex: none; padding: 8px 14px; border-radius: 999px;
      background: var(--grouped); font-size: 14px; font-weight: 500;
    }
    .chip.on { background: var(--accent-fill); color: var(--blue); box-shadow: inset 0 0 0 1px var(--accent-stroke); }
    .chips-empty { font-size: 14px; color: var(--label-2); padding: 8px 4px; }

    /* 입력창 (메시지 앱 스타일) */
    .composer { display: flex; flex-direction: column; gap: 10px; }
    .field {
      display: flex; align-items: center; gap: 6px;
      border-radius: 22px; padding: 4px 4px 4px 16px;
      background: var(--bg); box-shadow: inset 0 0 0 0.5px var(--sep);
    }
    .field input {
      flex: 1; min-width: 0; border: 0; outline: none; background: none;
      color: var(--label); font: inherit; font-size: 16px; padding: 8px 0;
    }
    .field input::placeholder { color: var(--label-3); }
    .send {
      width: 44px; height: 44px; border-radius: 50%; flex: none;
      display: grid; place-items: center; background: var(--action); color: #fff;
    }
    .attach { width: 44px; height: 44px; flex: none; display: grid; place-items: center; color: var(--label-2); margin-left: 0; }
    .attach svg { width: 20px; height: 20px; }
    .attach:disabled { opacity: 0.4; }
    .attach[hidden] { display: none; }
    .mic { width: 44px; height: 44px; flex: none; display: grid; place-items: center; color: var(--label-2); border-radius: 12px; }
    .mic svg { width: 21px; height: 21px; }
    .mic:disabled { opacity: 0.4; }
    .mic .stop { display: none; }
    .mic.on { color: var(--red); }
    .mic.on .talk { display: none; }
    .mic.on .stop { display: block; }
    .voice-bar { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; min-height: 44px; padding-left: 12px; border-radius: 11px; background: var(--fill); font-size: 14px; font-weight: 600; }
    .voice-bar[hidden], .voice-bar [hidden] { display: none; }
    .voice-bar::before { content: ''; flex: none; width: 9px; height: 9px; border-radius: 50%; background: var(--label-3); }
    .voice-bar[data-phase="rec"]::before { background: var(--red); animation: voice-pulse 1.2s ease-in-out infinite; }
    .voice-bar[data-phase="failed"]::before { background: var(--orange); }
    .voice-bar span { flex: 1; min-width: 0; font-variant-numeric: tabular-nums; }
    .voice-bar button { flex: none; min-height: 44px; padding: 0 12px; font-size: 14px; font-weight: 600; color: var(--blue); }
    @keyframes voice-pulse { 50% { opacity: 0.3; } }
    @media (prefers-reduced-motion: reduce) { .voice-bar::before { animation: none !important; } }
    .send:disabled { background: var(--fill); color: var(--label-3); }
    .send svg { width: 18px; height: 18px; }
    .clip-bar { display: grid; gap: 6px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 108px), 1fr)); }
    .clip-btn {
      min-width: 0; min-height: 44px; padding: 8px 4px; border-radius: 9px;
      background: var(--fill); color: var(--label); font-size: 12.5px; font-weight: 600;
      white-space: nowrap; text-align: center;
    }
    #pane-cmd .clip-btn { display: flex; align-items: center; justify-content: center; gap: 5px; word-break: keep-all; white-space: normal; font-size: 13px; }
    #pane-cmd .clip-bar { grid-template-columns: 1.3fr 1fr .85fr; }
    #pane-cmd .clip-bar.pairs { grid-template-columns: 1fr 1fr; }
    .clip-section + .clip-section { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--sep); }
    .clip-label { display: flex; justify-content: space-between; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 13px; font-weight: 650; margin: 0 2px 8px; }
    .clip-label span { color: var(--label-2); font-size: 12px; font-weight: 500; }
    @media (max-width: 374px) {
      #pane-cmd .clip-bar:not(.pairs) svg { display: none; }
      #pane-cmd .clip-btn { font-size: 12px; gap: 3px; }
    }
    @media (max-height: 640px) and (orientation: portrait) {
      #pane-cmd > .group-title:first-child { margin-top: 5px; }
      #pane-cmd > .group-title:first-child + .card { padding-block: 6px; }
      .clip-section + .clip-section { margin-top: 6px; padding-top: 5px; }
      .clip-label { margin-bottom: 4px; }
    }
    .clip-btn svg { flex: none; width: 16px; height: 16px; }
    .clip-btn.primary { background: var(--accent-fill); color: var(--blue); }
    .clip-btn.clear { color: var(--label-2); }
    .clip-btn:active { opacity: 1; transform: scale(0.95); background: var(--thumb); }

    /* 키 패드 */
    .key-head, .key-dialog header, .key-dialog footer { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    #pane-key section:first-child h2 { color: var(--blue); }
    .key-head { margin: 7px 0 4px; padding-left: 4px; }
    .key-head h2, .key-dialog h2 { color: var(--label); font-size: 16px; font-weight: 700; }
    .key-head button, .key-dialog button:not(.key) { min-width: 44px; min-height: 44px; padding: 0 9px; color: var(--blue); border-radius: 10px; font-size: 13px; font-weight: 650; }
    .key-head button { background: var(--accent-fill); }
    .keys {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px;
    }
    .card.keys { padding: 8px; }
    .key {
      position: relative; min-height: 54px; border-radius: 10px; background: var(--fill);
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
      font-size: 15px; font-weight: 650; font-variant-numeric: tabular-nums;
    }
    .key small { font-size: 10.5px; font-weight: 500; color: var(--label-2); }
    .key.tint, .dock-key.tint { color: var(--green); }
    .key.danger, .dock-key.danger { color: var(--red); }
    :is(.key,.dock-key)[data-key="enter"] { color: var(--blue); background: var(--accent-fill); box-shadow: inset 0 0 0 1px var(--accent-stroke); }
    :is(.key,.dock-key):is([data-key="left"],[data-key="right"],[data-key="up"],[data-key="down"]) { color: var(--blue); font-size: 19px; line-height: 1; }
    .key:active, .dock-key:active { opacity: 1; transform: scale(0.94); background: var(--accent-fill); }
    #termKeys .key:last-child { grid-column: span 2; }
    .key-dialog {
      width: min(96vw, 490px); max-width: none; max-height: calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 20px);
      margin: auto; padding: 10px; background: var(--grouped); color: var(--label); border: 1px solid var(--sep);
      border-radius: 16px; box-shadow: var(--dialog-shadow);
    }
    .key-dialog[open] { display: flex; flex-direction: column; gap: 6px; }
    .key-dialog::backdrop { background: rgba(10, 17, 34, .52); }
    .key-dialog header, .key-dialog footer { flex: none; }
    .key-dialog header { padding-left: 4px; }
    #keyCount { margin-right: auto; color: var(--blue); font-size: 13px; font-weight: 650; }
    #keyHint { flex: none; padding: 0 5px 4px; line-height: 1.5; color: var(--label-2); font-size: 12px; word-break: keep-all; }
    #keySelection { min-height: 0; padding: 4px; overflow: auto; overscroll-behavior: contain; }
    #keySelection .key { padding-top: 7px; min-height: 60px; color: var(--label); box-shadow: none; background: var(--fill); }
    #keySelection .key[aria-pressed="true"] { background: var(--accent-fill); color: var(--blue); box-shadow: inset 0 0 0 1.5px var(--blue); }
    #keySelection .key[data-order]::after {
      content: attr(data-order); position: absolute; top: 1px; right: 2px; font-size: 10px; font-weight: 700;
      display: grid; place-items: center; width: 16px; height: 16px; border-radius: 50%; color: #fff; background: var(--action-bg);
    }
    .key-dialog footer { border-top: 1px solid var(--sep); padding-top: 6px; }
    .key-dialog #keySave { min-width: 76px; padding: 0 16px; color: white; background: var(--action); margin-left: auto; }
    #keySave:disabled { opacity: .5; }
    @media (orientation: landscape) and (max-height: 519px) {
      .key-dialog { width: min(94vw, 780px); padding: 6px 10px; gap: 2px; }
      #keySelection { grid-template-columns: repeat(auto-fit, minmax(76px, 1fr)); }
    }

    /* AI 에이전트 목록 (설정 앱 스타일) */
    .list { background: var(--grouped); border-radius: 12px; overflow: hidden; }
    #pcList .row.destructive { border-top: 1px solid var(--sep); color: var(--red); }
    .row {
      width: 100%; display: flex; align-items: center; gap: 12px;
      padding: 0 16px; min-height: 52px; text-align: left;
    }
    .row:active { opacity: 1; background: var(--fill); }
    .row + .row .row-body { box-shadow: inset 0 0.5px 0 var(--sep); }
    .app-icon {
      width: 30px; height: 30px; border-radius: 7px; flex: none;
      display: grid; place-items: center; color: var(--blue); background: var(--fill);
    }
    .app-icon.success { color: var(--green); }
    .app-icon.warning { color: var(--orange); }
    .app-icon.danger { color: var(--red); }
    .row-body {
      flex: 1; align-self: stretch; display: flex; align-items: center; justify-content: space-between;
      gap: 8px; min-height: 52px;
    }
    .row-name { font-size: 17px; }
    .row-meta { display: flex; align-items: center; gap: 6px; color: var(--label-3); font-size: 15px; }
    .row-meta code { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: 13px; color: var(--label-2); }
    .chev { width: 8px; height: 13px; }

    /* 전송 확인 알림 (iOS HUD) */
    .toast {
      position: fixed; left: 50%; bottom: calc(24px + env(safe-area-inset-bottom)); z-index: 30;
      transform: translate(-50%, 20px); opacity: 0; pointer-events: none;
      width: max-content; max-width: min(90vw, 480px);
      padding: 10px 18px; border-radius: 999px; font-size: 14px; font-weight: 500;
      color: var(--label); background: var(--bar);
      -webkit-backdrop-filter: saturate(180%) blur(20px); backdrop-filter: saturate(180%) blur(20px);
      box-shadow: 0 0 0 0.5px var(--sep), 0 8px 24px rgba(0, 0, 0, 0.3);
      transition: opacity 0.25s ease, transform 0.25s ease;
    }
    .toast.show { opacity: 1; transform: translate(-50%, 0); }

    /* 알림 설정 시트 (iOS 하단 시트) */
    .sheet-backdrop {
      position: fixed; inset: 0; z-index: 40; background: rgba(0, 0, 0, 0.4);
      opacity: 0; pointer-events: none; transition: opacity 0.25s ease;
    }
    .sheet {
      visibility: hidden; width: min(100%, 540px); margin-inline: auto; max-height: calc(95dvh - env(safe-area-inset-top)); overflow: auto; overscroll-behavior: contain;
      position: fixed; left: 0; right: 0; bottom: 0; z-index: 41;
      background: var(--grouped); border-radius: 14px 14px 0 0;
      padding: 8px 20px calc(24px + env(safe-area-inset-bottom));
      transform: translateY(105%); transition: transform 0.32s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .sheet-open .sheet-backdrop { opacity: 1; pointer-events: auto; }
    .sheet-open .sheet { visibility: visible; transform: translateY(0); }
    .grabber { width: 36px; height: 5px; border-radius: 3px; background: var(--label-3); margin: 0 auto 14px; }
    .sheet h2 { overflow-wrap: anywhere; font-size: 20px; font-weight: 700; letter-spacing: -0.02em; margin-bottom: 6px; }
    .sheet p { font-size: 15px; color: var(--label-2); margin-bottom: 16px; }
    .steps { list-style: none; counter-reset: step; margin-bottom: 18px; }
    .steps li { counter-increment: step; display: flex; gap: 10px; align-items: center; padding: 8px 0; font-size: 15px; }
    .steps li::before {
      content: counter(step); flex: none; width: 24px; height: 24px; border-radius: 50%;
      display: grid; place-items: center; background: var(--fill); font-size: 13px; font-weight: 600;
    }
    .big-btn {
      width: 100%; height: 50px; border-radius: 12px; font-size: 17px; font-weight: 600;
      background: var(--action); color: #fff; margin-top: 8px;
    }
    .big-btn.plain { background: var(--fill); color: var(--blue); }
    .big-btn.destructive { background: none; color: var(--red); }
    .big-btn.danger { background: #aa343d; }

    /* ---- 모바일 배치: 화면은 위, 입력창은 엄지가 닿는 맨 아래에 고정 ---- */
    html { scroll-padding-bottom: calc(var(--dock-h, 120px) + var(--ime-offset, 0px) + 8px); }
    body { padding-bottom: calc(var(--dock-h, 120px) + var(--ime-offset, 0px) + 16px); }
    .viewer { min-height: clamp(145px, 24vh, 245px); max-height: clamp(180px, 39dvh, 425px); }
    .toast { bottom: calc(var(--dock-h, 120px) + var(--ime-offset, 0px) + 10px); }
    .dock {
      position: fixed; left: 0; right: 0; bottom: var(--ime-offset, 0px); z-index: 25;
      padding: 8px max(10px, env(safe-area-inset-right)) calc(8px + env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left));
      background: var(--bar);
      border-top: 1px solid var(--sep);
      box-shadow: inset 0 1px 0 var(--edge-light);
      display: grid; gap: 6px;
    }
    body.fs .dock { display: none; }
    .dock-context { display: grid; gap: 6px; min-width: 0; }
    .dock-compose { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .quick-toggle { min-height: 44px; padding: 0 10px; background: var(--fill); border-radius: 11px; font-size: 13px; font-weight: 650; }
    .quick-toggle::after { content: ''; display: inline-block; width: 6px; height: 6px; margin-left: 6px; vertical-align: middle; border: solid currentColor; border-width: 1.5px 1.5px 0 0; transform: rotate(-45deg); }
    .quick-toggle[aria-expanded="true"]::after { transform: rotate(135deg); }
    .quick-toggle[aria-expanded="true"] { background: var(--accent-fill); color: var(--blue); box-shadow: inset 0 0 0 1px var(--accent-stroke); }
    .dock-top { display: flex; align-items: center; gap: 8px; }
    .dock-target {
      flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px;
      min-height: 44px; padding: 6px 10px; border-radius: 9px; background: var(--fill);
      font-size: 13px; font-weight: 600; text-align: left;
    }
    .dock-target b { color: var(--label-2); font-weight: 500; flex: none; }
    .dock-target span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dock-target.is-missing { color: var(--orange); }
    .dock .segmented { flex: none; }
    .dock .segmented button { min-height: 44px; padding: 6px 10px; font-size: 13px; }
    .dock-keys { display: grid; grid-template-columns: repeat(min(5, var(--key-count, 5)), minmax(0, 1fr)); gap: 5px; }
    .dock-keys[hidden] { display: none; }
    .dock-key {
      min-width: 0; height: 44px; gap: 2px; border-radius: 9px; background: var(--fill);
      font-size: 13px; font-weight: 600; display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1.1;
    }
    .dock-key small { font-size: 10px; letter-spacing: -.03em; line-height: 1.3; font-weight: 500; color: var(--label-2); white-space: nowrap; }
    .dock .field { gap: 2px; padding-left: 4px; min-width: 0; flex: 1; background: var(--field-bg); box-shadow: inset 0 0 0 1px var(--sep); }
    .dock .field:has(.attach[hidden]) { padding-left: 12px; }
    .dock-target:not(.pc-mode):not(.is-missing) { background: var(--accent-fill); color: var(--blue); }
    .dock-target:not(.pc-mode)::after { content: ""; flex: none; margin-left: auto; width: 6px; height: 6px; border-right: 1.5px solid; border-bottom: 1.5px solid; transform: rotate(-45deg); }
    .dock-target.pc-mode { color: var(--orange); box-shadow: inset 0 0 0 1px currentColor; }
    .dock .field:focus-within { box-shadow: inset 0 0 0 1.5px var(--blue); }
    .remote-layout { max-width: 1560px; margin-inline: auto; }
    #mainMenuTabs, #workspaceAgents, #viewerWrap { scroll-margin-top: calc(66px + env(safe-area-inset-top)); }
    @media (max-width: 380px) {
      #screenSeg button { font-size: 12px; padding-inline: 1px; }
      .screen-switch { gap: 4px; }
      .screen-switch svg { display: none; }
      .nav-actions { gap: 2px; }
      .nav { gap: 4px; }
      .nav-left { gap: 6px; }
      .text-tools .text-meta { visibility: hidden; }
      .dock-target.pc-mode b { display: none; }
      #clickSeg button { font-size: 12px; padding-inline: 1px; }
      .cmd-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .quick-toggle { padding-inline: 8px; }
      .dock .field { gap: 0; }
      .dock-compose { gap: 4px; }
    }
    @media (min-width: 740px) and (min-height: 520px) {
      body { --gutter-l: max(18px, env(safe-area-inset-left)); --gutter-r: max(18px, env(safe-area-inset-right)); }
      .remote-layout { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(310px, 1fr); gap: clamp(12px, 2vw, 28px); align-items: start; padding-block: 14px; }
      .stack { min-width: 0; margin: 0; }
      body:not(.fs) .viewer { width: 100%; margin: 0; min-height: clamp(205px, 33dvh, 440px); max-height: max(205px, calc(100dvh - var(--dock-h, 120px) - 260px)); }
      .tools-panel { border-left: 1px solid var(--sep); padding-left: clamp(12px, 1.4vw, 20px); max-height: calc(100dvh - var(--dock-h, 120px) - 110px - env(safe-area-inset-top)); overflow: auto; overscroll-behavior: contain; scroll-padding-top: 64px; }
      .menu-tabs { margin-top: 0; position: sticky; top: 0; z-index: 2; }
      #workspaceAgents, #mainMenuTabs { scroll-margin-top: 4px; }
      .tools-panel .cmd-grid { grid-template-columns: repeat(auto-fit, minmax(115px, 1fr)); }
      body:not(.fs) .dock { grid-template-columns: minmax(290px, 0.82fr) minmax(0, 1.5fr); align-items: center; column-gap: 20px; padding-inline: max(var(--gutter-l), calc((100% - 1560px) / 2)) max(var(--gutter-r), calc((100% - 1560px) / 2)); }
    }
    /* 채팅 보기: 터미널 글자를 휴대폰 폭에 맞춰 다시 줄바꿈한다. 색은 PC 터미널(흰 바탕) 설정과 같게 둔다 */
    .term-text {
      display: none; min-height: 100%; padding: 10px 12px 16px;
      background: #ffffff; color: #1d1d1f;
      font-family: ui-monospace, "SF Mono", Menlo, "Cascadia Mono", Consolas, "Apple SD Gothic Neo", monospace;
      font-size: var(--term-font, 12.5px); line-height: 1.45; letter-spacing: 0;
      white-space: pre-wrap; overflow-wrap: anywhere;
      -webkit-user-select: text; user-select: text; -webkit-touch-callout: default;
    }
    .term-text .tl { min-height: 1.45em; }
    /* ⇆ 버튼: 표·상자처럼 칸 위치가 중요한 화면은 줄바꿈 없이 가로로 밀어 본다 */
    .term-text.grid { white-space: pre; overflow-wrap: normal; width: max-content; min-width: 100%; box-sizing: border-box; }
    /* 전체 화면 앱의 옆 창(대시보드 등)은 접어서 위에 둔다 */
    .term-side { margin: 0 0 8px; padding: 0 0 8px; border-bottom: 1px solid #e5e5ea; }
    .term-side summary {
      min-height: 44px; display: flex; align-items: center; gap: 6px; cursor: pointer;
      font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
      font-size: 12px; color: #5d687a; list-style: none;
    }
    .term-side summary::-webkit-details-marker { display: none; }
    .term-side summary::before { content: '▸'; transition: transform 0.15s; }
    .term-side[open] summary::before { transform: rotate(90deg); }
    .text-tools #textWrapBtn[aria-pressed="true"] { background: var(--blue); color: #fff; }
    .term-text .u { text-decoration: underline; }
    .term-text .i { font-style: italic; }
    .term-text .b { font-weight: 700; }
    .term-note {
      margin: 0 0 8px; padding: 0 0 8px; border-bottom: 1px solid #e5e5ea;
      font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
      font-size: 12px; line-height: 1.45; color: #5d687a; white-space: normal;
    }
    .term-empty {
      display: grid; gap: 10px; place-items: center; text-align: center; padding: 36px 12px;
      font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
      font-size: 14px; line-height: 1.5; color: #515b6a; white-space: normal;
    }
    .term-empty button { min-height: 44px; padding: 0 16px; border-radius: 10px; background: #e2ebfb; color: #1559b4; font-size: 14px; font-weight: 600; }
    .viewer.text-mode { background: #ffffff; }
    .viewer.text-mode .img-container { display: none; }
    .viewer.text-mode .term-text { display: block; }
    body:not(.fs) .viewer.text-mode {
      height: calc(100dvh - var(--dock-h, 120px) - var(--ime-offset, 0px) - 258px - env(safe-area-inset-top));
      min-height: 78px; max-height: none;
    }
    @media (min-width: 740px) and (min-height: 520px) {
      body:not(.fs) .viewer.text-mode { height: max(260px, calc(100dvh - var(--dock-h, 120px) - 202px)); }
    }
    /* 세로 화면은 메뉴 두께를 남기고, 가로 화면은 짧은 공간을 두 열로 나눈다. */
    @media (max-width: 739px) and (orientation: portrait) {
      body:not(.fs) .viewer:not(.text-mode) {
        min-height: 110px; max-height: max(110px, calc(100dvh - var(--dock-h, 120px) - 322px - env(safe-area-inset-top)));
      }
    }
    @media (min-width: 560px) and (max-height: 519px) and (orientation: landscape) {
      .remote-layout { display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(298px, 1fr); gap: 12px; padding-block: 6px; align-items: start; }
      .stack { min-width: 0; margin-top: 0; gap: 4px; }
      .tools-panel { max-height: max(150px, calc(100dvh - var(--dock-h, 120px) - 73px - env(safe-area-inset-top))); overflow: auto; overscroll-behavior: contain; scroll-padding-top: 66px; }
      .menu-tabs { position: sticky; top: 0; z-index: 2; margin-top: 0; }
      #workspaceAgents, #mainMenuTabs { scroll-margin-top: 4px; }
      .dock-context { display: contents; }
      .dock-keys { grid-column: 1 / -1; grid-row: 1; grid-template-columns: repeat(var(--key-count, 5), minmax(0, 1fr)); }
      .voice-bar { grid-row: 2; }
      body:not(.fs) .dock { grid-template-columns: minmax(250px, 4fr) minmax(0, 5fr); align-items: center; }
      body:not(.fs) .viewer { width: 100%; margin: 0; min-height: 94px; max-height: max(94px, calc(100dvh - var(--dock-h, 120px) - 228px)); }
      body:not(.fs) .viewer.text-mode { height: max(78px, calc(100dvh - var(--dock-h, 120px) - 172px)); min-height: 78px; max-height: none; }
    }
    @media (min-width: 560px) and (max-width: 739px) and (orientation: landscape) and (max-height: 519px) {
      .nav { position: relative; }
      .quick-toggle { padding-inline: 4px; }
      .dock-compose, .dock-top, .screen-switch { gap: 4px; }
      .dock-target { padding-inline: 6px; }
      .dock-target b, .screen-switch svg, .text-tools .text-meta { display: none; }
      .dock .segmented button { padding-inline: 6px; min-width: 44px; }
      .remote-layout { grid-template-columns: minmax(0, 1fr) minmax(268px, 44%); gap: 8px; padding-block: 4px; }
      .screen-switch button, #clickSeg button { font-size: 12px; padding-inline: 2px; }
      .screen-switch .live-open-btn { padding-inline: 6px; }
      .toolbar .text-tools button { flex: 1; padding-inline: 2px; white-space: nowrap; }
      .toolbar .text-tools #textBottomBtn { flex: 1.4; }
    }
    .text-tools { display: none; flex: 1; min-width: 0; gap: 6px; align-items: center; }
    .toolbar.text-mode .text-tools { display: flex; }
    .toolbar.text-mode #clickSeg, .toolbar.text-mode #screenHint, .toolbar.text-mode #zoomSeg { display: none; }
    .text-tools button {
      min-width: 44px; min-height: 44px; padding: 0 10px; border-radius: 10px;
      background: var(--fill); color: var(--blue); font-size: 14px; font-weight: 650;
    }
    .text-tools .text-meta { flex: 1; min-width: 0; font-size: 11px; line-height: 1.4; color: var(--label-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .term-text .tl.rule { white-space: pre; overflow: hidden; }
    .text-tools #textBottomBtn.has-new, .fs-btn.has-new { background: var(--action); color: #fff; }

    #pane-agent #workspaceRoot { margin: 12px 0 0; padding: 14px; }

    /* 세로 화면에서는 보던 화면 옆에 메뉴를 두고, 도구 안에서만 목록을 움직인다. */
    #phoneRail, #cmdSwitch { display: none; }
    body.phone-layout:not(.fs) {
      display: flex; flex-direction: column; height: 100vh; height: 100dvh; min-height: 0; overflow: hidden;
      --gutter-l: max(7px, env(safe-area-inset-left)); --gutter-r: max(7px, env(safe-area-inset-right));
      padding-bottom: calc(var(--dock-h, 120px) + var(--ime-offset, 0px));
    }
    .phone-layout .nav { flex: none; }
    .phone-layout:not(.fs) .remote-layout {
      flex: 1; min-height: 0; width: 100%; padding-block: 7px; container: remote / size;
      display: grid; grid-template-columns: minmax(0,1fr) 54px;
      grid-template-rows: auto minmax(0,1fr) auto; gap: 7px;
    }
    /* 도구가 화면 폭을 다 쓰는 높이에서는 여섯 탭과 접기 버튼 자리를 확보한다. */
    .phone-layout:not(.fs) .remote-layout.tools-open {
      grid-template-rows: auto minmax(clamp(0px,100% - 305px,280px),1fr) auto minmax(0,1.1fr);
    }
    .phone-layout:not(.fs) .stack { display: contents; }
    .phone-layout .screen-switch { grid-area: 1 / 1 / 2 / -1; }
    .phone-layout:not(.fs) #viewerWrap {
      grid-area: 2 / 1; width: 100%; min-width: 0; margin: 0; height: 100%; min-height: 0; max-height: none;
      border-radius: 12px; overscroll-behavior: contain;
    }
    .phone-layout .term-text { padding-inline: 9px; }
    .phone-layout #screenToolbar { grid-area: 3 / 1; min-width: 0; gap: 4px; }
    .phone-layout .text-tools { gap: 4px; }
    .phone-layout .text-tools #textBottomBtn { flex: none; min-width: 54px; font-size: 12px; }
    .phone-layout .text-tools button { padding-inline: 4px; white-space: nowrap; }
    .phone-layout #clickSeg button { padding-inline: 1px; font-size: 12px; min-width: 44px; }
    .phone-layout #clickSeg button:last-child { flex: 1.25; }
    .phone-layout:not(.fs) #phoneRail {
      grid-area: 2 / 2 / -1 / 3; align-self: start; max-height: 100%; min-height: 0;
      display: flex; flex-direction: column; gap: 3px;
    }
    .phone-layout #mainMenuTabs {
      display: flex; flex-direction: column; gap: 1px; padding: 2px 4px; margin: 0;
      overflow: auto; overscroll-behavior: contain; scrollbar-width: none; scroll-margin: 0;
    }
    .phone-layout .menu-tab {
      min-height: 44px; padding: 3px 1px; font-size: 11px; gap: 3px; flex: 0 0 clamp(44px, 6.6dvh, 54px);
    }
    .phone-layout .menu-tab:focus-visible { outline-offset: -2px; }
    .phone-layout .menu-tab[aria-expanded="true"]::before {
      content: ""; position: absolute; left: 0; top: 25%; height: 50%; width: 3px;
      background: var(--blue); border-radius: 0 3px 3px 0;
    }
    .phone-layout .tf-badge { left: auto; top: 0; right: -2px; }
    #phoneClose {
      flex: none; display: flex; flex-direction: column; align-items: center; justify-content: center;
      gap: 2px; min-height: 44px; font-size: 11px; font-weight: 600; color: var(--blue);
      background: var(--accent-fill); border-radius: 11px;
    }
    .remote-layout:not(.tools-open) #phoneClose, .phone-layout .remote-layout:not(.tools-open) #toolsPanel { display: none; }
    .phone-layout #toolsPanel {
      grid-area: 4 / 1; min-width: 0; min-height: 0; overflow: auto; overscroll-behavior: contain;
      border-top: 1px solid var(--sep); padding: 5px 1px 10px; scroll-padding: 6px;
      -webkit-overflow-scrolling: touch;
    }
    .phone-layout #workspaceAgents { scroll-margin-top: 0; }
    .phone-layout #pane-agent #workspaceRoot { margin-top: 0; padding: 10px; }
    .phone-layout .ws-tasks, .phone-layout .list.tf-list { max-height: none; overflow: visible; }
    .phone-layout #tfDirection, .phone-layout .key-head { margin-top: 0; }
    .phone-layout #toolsPanel .group-title { margin: 8px 5px 5px; }
    .phone-layout #toolsPanel .card { padding: 7px; }
    .phone-layout #cmdSwitch { display: flex; margin-bottom: 6px; }
    .phone-layout #cmdSwitch button { min-height: 44px; white-space: nowrap; }
    .phone-layout #pane-cmd .group-title, .phone-layout #pane-cmd:not(.copy-open) #copyTools,
    .phone-layout #pane-cmd.copy-open #savedTools { display: none; }
    .phone-layout .cmd-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%,108px),1fr)); gap: 5px; }
    .phone-layout .cmd-btn { min-width: 0; padding: 7px; word-break: keep-all; }
    .phone-layout .cmd-btn code { font-size: 12px; }
    .phone-layout .custom-chip button { padding-inline: 8px; }
    .phone-layout .keys { gap: 4px; }
    .phone-layout .key { min-width: 0; font-size: 14px; }
    .phone-layout .key-head h2 { font-size: 14px; }
    .phone-layout .key-head button { flex: none; }
    .phone-layout .tf-select, .phone-layout .tf-bar { gap: 4px; flex-wrap: wrap; }
    .phone-layout .tf-select label { padding-left: 4px; gap: 6px; min-width: 80px; }
    .phone-layout .tf-select .clip-btn, .phone-layout .tf-bar .clip-btn { padding-inline: 9px; }
    @container remote (min-height: 585px) {
      .phone-layout .tools-open #phoneRail { grid-row-end: 4; }
      .phone-layout #toolsPanel { grid-column: 1 / -1; }
      .phone-layout .menu-tab { flex-basis: 45px; }
    }
    @container remote (max-height: 455px) {
      .phone-layout .menu-tab { flex-basis: 44px; }
      .phone-layout #screenToolbar:not(.text-mode) { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: thin; }
      .phone-layout #screenToolbar:not(.text-mode) .icon-btn { order: -1; flex: none; }
      .phone-layout #clickSeg { flex: 1 0 max(242px, calc(100% - 48px)); }
      .phone-layout #screenHint { min-width: 86px; }
    }
    @container remote (max-height: 350px) {
      .phone-layout #phoneClose { display: none; }
    }
    @container remote (max-height: 260px) {
      .phone-layout .screen-switch { display: none; }
      .phone-layout .tools-open #screenToolbar { display: none; }
    }
    @container (max-width: 290px) {
      .phone-layout .key { font-size: 12px; }
      .phone-layout .key small { font-size: 10px; }
      .phone-layout .tf-bar .clip-btn { padding-inline: 5px; }
      .phone-layout #tfDirection button { font-size: 12px; white-space: normal; }
      .phone-layout .custom-chip button { font-size: 12px; }
      .phone-layout #pane-cmd .clip-btn { font-size: 12px; }
      .phone-layout .ws-head-actions { flex-wrap: wrap; }
    }

    /* 도구를 옮겨도 글자, 입력 방향과 키 순서는 그대로 유지한다. */
    .remote-layout.tools-left { direction: rtl; }
    .remote-layout.tools-left > * { direction: ltr; }
    body:not(.phone-layout) .tools-left #toolsPanel { border-left: 0; padding-left: 0; }
    #mainMenuTabs .menu-tab[hidden], .phone-layout #prefWide, body:not(.phone-layout) #prefPhone { display: none; }
    .phone-layout .tools-left .menu-tab[aria-expanded=true]::before { left: auto; right: 0; }
    .phone-layout:not(.fs) .remote-layout.tabs-bottom { grid-template-columns: minmax(0,1fr); grid-template-rows: auto minmax(0,1fr) auto auto; }
    .phone-layout:not(.fs) .remote-layout.tabs-bottom.tools-open { grid-template-rows: auto minmax(0,1fr) auto minmax(0,1.1fr) auto; }
    .phone-layout:not(.fs) .tabs-bottom #phoneRail { grid-area: -2 / 1 / -1 / -1; }
    .phone-layout .tabs-bottom #mainMenuTabs { flex-direction: row; gap: 2px; padding: 3px; }
    .phone-layout .tabs-bottom .menu-tab { flex: 1 0 44px; }
    .phone-layout .tabs-bottom #phoneClose, .phone-layout .tabs-bottom .menu-tab::before { display: none; }
    @container (max-width: 305px) {
      body:not(.phone-layout) .menu-tabs { gap: 0; padding-inline: 2px; }
      body:not(.phone-layout) .menu-tab { padding-inline: 0; font-size: 11px; }
    }
    .keys-right #quickKeysToggle { order: 2; }
    .keys-below #dockKeys { grid-column: 1 / -1; grid-row: auto; }
    .keys-below .quick-toggle::after { transform: rotate(135deg); }
    .keys-below .quick-toggle[aria-expanded="true"]::after { transform: rotate(-45deg); }
    .keys-single #dockKeys:not([hidden]) {
      display: flex; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x proximity;
      min-width: 0; scrollbar-width: thin; padding-block: 1px;
    }
    .keys-single .dock-key { flex: 1 0 60px; scroll-snap-align: start; }
    .pref-heading { display: flex; align-items: center; justify-content: space-between; padding: 6px 3px; gap: 4px; }
    .pref-heading h2 { font-size: 15px; white-space: nowrap; }
    #prefStatus { font-size: 11px; color: var(--label-2); text-align: right; }
    .pref-group { margin-bottom: 9px; }
    .pref-group h3 { font-size: 13px; margin: 3px 4px 6px; font-weight: 600; }
    .pref-group > h3:not(:first-child) { margin-top: 14px; }
    #pane-settings button { min-height: 44px; font-size: 13px; }
    #pane-settings .segmented { width: 100%; }
    .pref-link, #prefReset {
      display: flex; align-items: center; width: 100%; gap: 8px; padding: 0 10px;
      color: var(--blue); font-weight: 600; border-radius: 9px; background: var(--accent-fill);
    }
    .pref-link { margin-top: 6px; }
    .pref-link span { margin-left: auto; font-size: 12px; color: var(--label-2); font-weight: 500; }
    .pref-link::after { content: ""; width: 6px; height: 6px; border: 1.5px solid; border-width: 1.5px 1.5px 0 0; transform: rotate(45deg); }
    #prefReset { justify-content: center; background: var(--fill); }
    .pref-note { font-size: 12px; padding: 4px; line-height: 1.5; color: var(--label-2); word-break: keep-all; }
    #keyReorder { background: var(--accent-fill); }
    #keyDialog header { gap: 6px; }
    #keyReorder:disabled, #orderList button:disabled { opacity: .35; }
    #orderList { min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 2px; list-style: none; }
    #orderList li { display: flex; align-items: center; gap: 4px; padding: 4px 0; border-bottom: 1px solid var(--sep); }
    #orderList li.drop { box-shadow: inset 0 0 0 2px var(--blue); border-radius: 10px; }
    .order-label { flex: 1; min-width: 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
    .order-label small { display: block; font-size: 11px; font-weight: 500; color: var(--label-2); }
    .order-grip { flex: none; width: 44px; height: 44px; display: grid; place-items: center; color: var(--label-2); cursor: grab; touch-action: none; }
    .order-grip::before { content: ""; width: 16px; height: 24px; background: radial-gradient(circle, currentColor 1.65px, transparent 2px) 0 0 / 8px 8px; }
    #orderList button { padding: 0 6px; background: var(--fill); }
    #orderList button[data-step] { font-size: 18px; }
    #orderList button[aria-pressed=true] { background: var(--accent-fill); }
    #orderList button[aria-pressed=false] { color: var(--label-2); }
    #orderDialog #orderSave { min-width: 76px; padding: 0 16px; color: white; background: var(--action); margin-left: auto; }
    .order-feedback { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
    @media (max-width: 359px) {
      .key-dialog header { gap: 3px; }
      .key-dialog h2 { font-size: 14px; }
      .key-dialog header button:not(.key) { padding-inline: 5px; }
    }

    @media (prefers-reduced-motion: reduce) {
      button { transition: none; }
      button:active { transform: none !important; }
      .dot.live { animation: none; }
      .spinner { animation: none; }
      .sheet, .sheet-backdrop { transition: none; }
    }
  </style>
</head>
<body>
  <header class="nav">
    <div class="nav-left">
      <button type="button" id="reconnect" aria-label="지금 다시 연결" hidden onclick="retryConnection()">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-1.3 5.4M20 5v6h-6"/></svg>
      </button>
      <svg class="nav-brand" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 6 6-6 6m9-1h7"/></svg>
      <div class="nav-caption"><h1>VS Code</h1>
      <div class="status" role="status"><span class="dot" id="liveDot"></span><span id="statusText">연결 중…</span></div></div>
    </div>
    <button type="button" id="draftsBtn" aria-haspopup="dialog" hidden></button>
    <div class="nav-actions">
      <button class="icon-btn" id="bellBtn" onclick="openNotifySheet()" aria-label="알림 설정">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
      </button>
      <button class="icon-btn" id="maxBtn" onclick="toggleMaxTerminal()" aria-label="터미널 최대화">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
      </button>
      <button class="icon-btn" id="liveBtn" onclick="toggleLive()" aria-label="실시간 보기 일시정지">
        <svg id="liveIcon" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>
      </button>
    </div>
  </header>

  <main class="remote-layout">
  <section class="stack" aria-label="원격 PC 화면">
    <div class="screen-switch">
    <div class="segmented" id="screenSeg" role="group" aria-label="화면 선택">
      <button data-v="text" class="on" onclick="setScreenMode('text')">채팅</button>
      <button data-v="mon1" onclick="setScreenMode('mon1')">모니터 1</button>
      <button data-v="mon2" onclick="setScreenMode('mon2')">모니터 2</button>
    </div>

    <button type="button" class="live-open-btn" id="liveOpenBtn" onclick="openLiveControl()"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 3l16 7-7 3-3 7zM13 13l7 7"/></svg>직접 조작</button>
    </div>

    <!-- 화면을 누르면 그 위치를 PC 마우스로 실제 클릭합니다 (길게 누르면 클릭 종류 전환) -->
    <div class="viewer" id="viewerWrap" aria-describedby="screenHint">
      <div class="img-container" id="imgBox" onclick="onScreenClick(event)" oncontextmenu="return false;">
        <img id="screenImg" alt="" draggable="false" />
        <div class="tap-ripple" id="tapRipple"></div>
        <div class="sel-pin" id="selPin">시작점</div>
        <div class="drag-track" id="dragTrack" hidden></div>
      </div>
      <!-- 채팅 보기: 선택한 작업 터미널의 글자 (길게 눌러 복사 가능) -->
      <div class="term-text" id="termText" role="log" aria-label="선택한 터미널 내용"></div>
      <div class="placeholder" id="placeholder"><div class="spinner"></div><span id="placeholderText" role="status">화면 불러오는 중</span><button type="button" id="retryScreen" onclick="retryScreen()" hidden>다시 시도</button></div>
    </div>

    <div class="toolbar" id="screenToolbar">
      <div class="text-tools" id="textTools" role="group" aria-label="채팅 보기 도구">
        <button onclick="changeTermFont(-1)" aria-label="글자 작게">가−</button>
        <button onclick="changeTermFont(1)" aria-label="글자 크게">가+</button>
        <button id="textWrapBtn" onclick="toggleTextWrap()" aria-pressed="false" aria-label="줄바꿈 없이 가로로 보기">⇆</button>
        <span class="text-meta" id="textMeta"></span>
        <button id="textBottomBtn" onclick="scrollTextToBottom()" aria-label="맨 아래로">↓ 최신</button>
      </div>
      <div class="segmented" id="clickSeg" role="group" aria-label="PC 화면 조작 모드">
        <button data-v="left" aria-pressed="true" class="on" onclick="setClickType('left')">클릭</button>
        <button data-v="double" aria-pressed="false" onclick="setClickType('double')">더블</button>
        <button data-v="right" aria-pressed="false" onclick="setClickType('right')">우클릭</button>
        <button data-v="drag" aria-pressed="false" onclick="toggleScreenDrag()">드래그</button>
        <button data-v="select" aria-pressed="false" onclick="setClickType('select')">선택·복사</button>
      </div>
      <p class="screen-hint" id="screenHint" role="status">화면을 길게 누르면 조작 메뉴가 열려요.</p>
      <div class="segmented" id="zoomSeg">
        <button data-v="100" onclick="setZoom(100)">1×</button>
        <button data-v="175" class="on" onclick="setZoom(175)">1.75×</button>
        <button data-v="240" onclick="setZoom(240)">2.4×</button>
      </div>
      <button class="icon-btn" onclick="enterFullscreen()" aria-label="전체화면">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>
      </button>
    </div>
  </section>

  <!-- 전체화면일 때만 보이는 떠 있는 조작 막대 -->
  <div id="fsLayer">
  <div id="fsArea" class="float-area">
  <div id="fsPanel" class="float-box">
  <div class="fs-bar" id="fsBar" role="toolbar" aria-label="전체화면 조작">
    <div class="fs-row">
    <button id="fsMove" class="float-grip" aria-label="조작창 이동" title="끌어서 이동 · 누르면 위아래 전환"></button>
    <div class="segmented" id="fsScreenSeg">
      <button data-v="text" class="on" onclick="setScreenMode('text')">채팅</button>
      <button data-v="mon1" onclick="setScreenMode('mon1')">모니터 1</button>
      <button data-v="mon2" onclick="setScreenMode('mon2')">모니터 2</button>
    </div>
    <button class="fs-btn" id="fsHide" onclick="setFsBarHidden(true)">숨기기</button>
    </div>
    <div class="fs-row">
      <button class="fs-btn fs-read" aria-label="글자 작게" onclick="changeTermFont(-1)">가−</button>
      <button class="fs-btn fs-read" aria-label="글자 크게" onclick="changeTermFont(1)">가+</button>
      <button class="fs-btn fs-read" id="fsLatest" onclick="scrollTextToBottom()">↓ 최신</button>
      <button class="fs-btn fs-mouse" id="fsClickBtn" onclick="cycleClickType()">클릭</button>
      <button class="fs-btn fs-mouse" id="fsDragBtn" aria-pressed="false" onclick="toggleScreenDrag()">드래그</button>
      <button class="fs-btn fs-mouse" id="fsZoomBtn" onclick="cycleFsZoom()">맞춤</button>
      <button class="fs-btn" id="fsCompose" aria-expanded="false" aria-controls="dock" onclick="toggleFsCompose()">입력</button>
      <button class="fs-btn close" onclick="exitRemoteFullscreen()">닫기</button>
    </div>
  </div>
  <button class="fs-reveal float-reveal" id="fsReveal" aria-label="조작 막대 보이기">
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
  </button>
  </div>
  </div>
  </div>

  <!-- 메뉴를 복제하지 않고 화면 폭에 맞춰 같은 요소를 옮긴다. -->
  <div id="phoneRail">
    <button type="button" id="phoneClose" onclick="closePhoneTools()" aria-label="도구 접기" aria-controls="toolsPanel">
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="m6 5 6 6 6-6M6 12l6 6 6-6"/></svg>
      접기
    </button>
  </div>
  <div class="tools-panel" id="toolsPanel">
  <nav class="menu-tabs" id="mainMenuTabs" aria-label="원격 메뉴 탭">
    <button class="menu-tab on" data-tab="agent" onclick="setMenuTab('agent', true)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a4 4 0 0 1 4 4v2h2a2 2 0 0 1 2 2v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-8a2 2 0 0 1 2-2h2V6a4 4 0 0 1 4-4z"/><circle cx="9" cy="13" r="1"/><circle cx="15" cy="13" r="1"/></svg>
      <span>작업실</span>
    </button>
    <button class="menu-tab" data-tab="cmd" onclick="setMenuTab('cmd', true)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
      <span>명령어</span>
    </button>
    <button class="menu-tab" data-tab="key" onclick="setMenuTab('key', true)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/></svg>
      <span>키패드</span>
    </button>
    <button class="menu-tab" data-tab="send" onclick="setMenuTab('send', true)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 20V4M3 8l4-4 4 4M17 4v16M13 16l4 4 4-4"/></svg>
      <span>옮기기</span><b class="tf-badge" id="tfBadge" hidden></b>
    </button>
    <button class="menu-tab" data-tab="pc" onclick="setMenuTab('pc', true)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>
      <span>PC 관리</span>
    </button>
    <button class="menu-tab" data-tab="settings" onclick="setMenuTab('settings', true)">
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 5h3m4 0h11M3 12h11m4 0h3M3 19h6m4 0h8"/><circle cx="8" cy="5" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="11" cy="19" r="2"/></svg>
      <span>설정</span>
    </button>
  </nav>

  <!-- 탭: 작업실 (기본) -->
  <section class="tab-pane on" id="pane-agent">
    <section id="workspaceRoot" aria-label="AI 작업실"></section>
    <div id="otherTerminals" hidden>
      <div class="group-title">그 밖의 VS Code 터미널</div>
      <div class="chips" id="termList"></div>
    </div>
    <div id="workspaceAgents"></div>
  </section>

  <!-- 탭: 명령어 -->
  <section class="tab-pane" id="pane-cmd">
    <div class="segmented" id="cmdSwitch" role="group" aria-label="명령어 도구">
      <button class="on" data-v="saved" aria-pressed="true" aria-controls="savedTools" onclick="showCmdTools(false)">자주 쓰는 명령</button>
      <button data-v="copy" aria-pressed="false" aria-controls="copyTools" onclick="showCmdTools(true)">복사·붙여넣기</button>
    </div>
    <div id="copyTools">
      <div class="group-title">복사 · 붙여넣기</div>
      <div class="card">
        <div class="clip-section">
          <div class="clip-label">입력창 <span id="draftState"></span></div>
          <div class="clip-bar" role="group" aria-label="폰과 입력창">
            <button class="clip-btn primary" id="phonePaste" onclick="pastePhone()"><svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M6 4q0-2 2-2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2zM11 18h2"/></svg>폰에서 붙이기</button>
            <button class="clip-btn" id="phoneCopy" data-draft onclick="copyDraft()"><svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M8 8h12v13H8zM4 16V3h11"/></svg>폰에 복사</button>
            <button class="clip-btn clear" id="draftClear" data-draft onclick="clearPromptInput()"><svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M9 5h12v14H9l-6-7zM12 9l6 6m-6 0 6-6"/></svg>지우기</button>
          </div>
        </div>
        <div class="clip-section">
          <div class="clip-label">PC에서 가져오기 <span>입력창에 추가</span></div>
          <div class="clip-bar pairs" role="group" aria-label="PC에서 입력창으로 가져오기">
            <button class="clip-btn" onclick="startPartialSelect()"><svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M4 9V4h5m6 0h5v5m-5 11h5v-5m-16 0v5h5M8 12h8"/></svg>일부 선택</button>
            <button class="clip-btn" onclick="doSelectAll()"><svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M4 4h16v16H4zM8 12l3 3 5-6"/></svg>전체 선택</button>
            <button class="clip-btn primary" id="pcCopy" onclick="doPcCopy()"><svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M4 16v4h16v-4M12 3v12m-5-5 5 5 5-5"/></svg>선택 복사 → 폰</button>
            <button class="clip-btn" id="pcRead" onclick="readPcClipboard()"><svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M9 3h6v4H9zM8 5H5v16h14V5h-3M9 12h6m-6 4h4"/></svg>PC 복사본 읽기</button>
          </div>
        </div>
        <div class="clip-section">
          <div class="clip-label">입력창 → PC <span>마지막으로 누른 PC 창</span></div>
          <div class="clip-bar pairs" role="group" aria-label="입력창에서 PC 창으로 보내기">
            <button class="clip-btn primary" id="pcPaste" data-draft onclick="doPcPaste(false)"><svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M4 16v4h16v-4M12 15V3m-5 5 5-5 5 5"/></svg>붙여넣기</button>
            <button class="clip-btn" id="pcType" data-draft onclick="doPcPaste(true)"><svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M13 11a5 5 0 1 1 2 2l-7 7H4v-4zM17 7h.01"/></svg>한 줄 타이핑</button>
          </div>
        </div>
      </div>
    </div>
    <div id="savedTools">
      <div class="group-title">자주 쓰는 명령어</div>
      <div class="card">
        <div class="cmd-grid">
          <button class="cmd-btn" onclick="sendQuickCmd('/resume', '이어하기 (/resume)')">
            <code>/resume</code>
            <span>이전 대화 이어하기</span>
          </button>
          <button class="cmd-btn warn" onclick="sendQuickCmd('/permissions', '권한 설정 (/permissions)')">
            <code>/permissions</code>
            <span>권한 확인·변경</span>
          </button>
          <button class="cmd-btn" onclick="sendQuickCmd('/model', '모델 변경 (/model)')">
            <code>/model</code>
            <span>AI 모델 전환</span>
          </button>
          <button class="cmd-btn" onclick="sendQuickCmd('/status', '상태 확인 (/status)')">
            <code>/status</code>
            <span>현재 세션 상태</span>
          </button>
          <button class="cmd-btn" onclick="sendQuickCmd('/usage', '사용량 확인 (/usage)')">
            <code>/usage</code>
            <span>토큰·사용량 조회</span>
          </button>
          <button class="cmd-btn danger" onclick="sendQuickCmd('/quit', '종료 (/quit)')">
            <code>/quit</code>
            <span>세션 나가기</span>
          </button>
        </div>
        <div class="custom-cmds" id="customCmdList"></div>
        <div class="add-cmd-row">
          <input id="customCmdInput" aria-label="자주 쓰는 명령어 추가" placeholder="새 명령어"
            autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
            onkeydown="if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229){event.preventDefault();addCustomCmd();}" />
          <button onclick="addCustomCmd()">+ 추가</button>
        </div>
      </div>
    </div>
  </section>

  <!-- 탭 2: 키패드 -->
  <section class="tab-pane" id="pane-key">
    <section id="termPad">
      <div class="key-head">
        <h2 id="termKeysTitle">선택한 터미널</h2>
        <button type="button" id="editTermKeys" aria-label="터미널 빠른 키 편집" aria-haspopup="dialog" onclick="editQuickKeys('term')">빠른 키 편집</button>
      </div>
      <div class="card keys" id="termKeys" role="group" aria-labelledby="termKeysTitle"></div>
    </section>
    <section id="pcPad">
      <div class="key-head">
        <h2 id="pcKeysTitle">마지막으로 누른 PC 창</h2>
        <button type="button" id="editPcKeys" aria-label="PC 창 빠른 키 편집" aria-haspopup="dialog" onclick="editQuickKeys('pc')">빠른 키 편집</button>
      </div>
      <div class="card keys" id="pcKeys" role="group" aria-labelledby="pcKeysTitle"></div>
    </section>
  </section>

  <!-- 탭: 옮기기 (동작은 transfer-ui.js) -->
  <section class="tab-pane" id="pane-send">
    <div class="segmented" id="tfDirection" role="group" aria-label="옮기는 방향">
      <button type="button" data-v="in" class="on" aria-pressed="true" aria-label="이 기기로 받기">↓ 받기</button>
      <button type="button" data-v="out" aria-pressed="false" aria-label="이 기기에서 보내기">↑ 보내기</button>
      <button type="button" data-v="clip" aria-pressed="false">복사한 글</button>
    </div>
    <div id="tfIn">
    <div class="chips" id="tfRoots"></div>
    <div class="tf-bar">
      <button type="button" class="clip-btn" id="tfUp" aria-label="상위 폴더">↑</button>
      <span class="tf-path" id="tfPath"></span>
      <button type="button" class="clip-btn" id="tfReload" aria-label="목록 새로고침">↻</button>
      <button type="button" class="clip-btn primary" id="tfFolder">폴더 전체</button>
    </div>
    <button type="button" class="clip-btn primary" id="tfTap" aria-pressed="false" onclick="toggleSendTap()" hidden></button>
    <div class="tf-select">
      <label><input type="checkbox" id="tfAll"><span id="tfCount">전체 선택</span></label>
      <button type="button" class="clip-btn clear danger" id="tfDelete" hidden disabled>지우기</button>
      <button type="button" class="clip-btn primary" id="tfGet" disabled>선택 받기</button>
    </div>
    <div class="card tf-pick" id="tfPick" hidden>
      <strong id="tfPickName"></strong>
      <span class="tf-size" id="tfPickMeta"></span>
      <div class="clip-bar">
        <a class="clip-btn primary" id="tfDownload">내려받기</a>
        <button type="button" class="clip-btn" id="tfShare" hidden></button>
      </div>
    </div>
    <div class="list tf-list" id="tfList"></div>
    <p class="tf-status" id="tfStatus" role="status"></p>

    </div>

    <div id="tfOut" hidden>
      <label class="tf-dest"><span>PC에 저장할 곳</span><select id="tfDest"></select></label>
      <p class="tf-status" id="tfDestPath"></p>
      <div class="card" id="tfDrop">
        <input type="file" id="tfFile" multiple hidden>
        <input type="file" id="tfDir" webkitdirectory hidden>
        <div class="clip-bar">
          <button type="button" class="clip-btn primary" id="tfUpload">사진·파일 고르기</button>
          <button type="button" class="clip-btn" id="tfUploadDir" hidden>폴더 고르기</button>
        </div>
        <p class="tf-status" id="tfDropHint" hidden>파일이나 폴더를 이 화면에 끌어다 놓거나, 복사한 파일·캡처를 Ctrl+V로 붙여넣어도 됩니다.</p>
        <label class="tf-relay"><input type="checkbox" id="tfRelay"><span>다른 기기에도 보내기<small>PC에 저장하고, 다른 아이폰·노트북에서 바로 받을 수 있게 알립니다.</small></span></label>
      </div>
      <progress class="tf-progress" id="tfProgress" aria-label="전송 진행률" max="1" value="0" hidden></progress>
      <p class="tf-status" id="tfSendStatus" role="status"></p>
      <button type="button" class="clip-btn clip-wide" id="tfCancel" hidden>전송 중지</button>
      <button type="button" class="clip-btn clip-wide" id="tfSent">보낸 파일 보기·지우기</button>
    </div>

    <div id="tfClip" hidden>
    <div class="group-title">글 주고받기</div>
    <div class="card">
      <textarea class="tf-text" id="tfText" aria-label="주고받을 글" placeholder="PC에서 가져오거나, PC로 보낼 글을 붙여넣으세요"></textarea>
      <div class="clip-bar">
        <button type="button" class="clip-btn primary" id="tfTextGet">PC에서 가져오기</button>
        <button type="button" class="clip-btn" id="tfTextCopy">이 기기에 복사</button>
        <button type="button" class="clip-btn" id="tfTextSend">PC로 보내기</button>
      </div>
      <p class="tf-status" id="tfTextStatus" role="status"></p>
    </div>

    <div class="group-title">PC에서 복사한 기록</div>
    <div class="card" id="clipCard"><p class="tf-status">불러오는 중…</p></div>
    </div>
  </section>

  <!-- 탭 4: PC 관리 -->
  <section class="tab-pane" id="pane-pc">
    <div class="group-title">PC 제어 · 보안 잠금</div>
    <div class="list" id="pcList">
      <button class="row" onclick="unlockClick()">
        <span class="app-icon success">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>
        </span>
        <span class="row-body"><span class="row-name">클릭 잠금 해제</span><span class="row-meta">안 풀리면 TEWeb 종료</span></span>
      </button>
      <button class="row" onclick="pressNo()">
        <span class="app-icon">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M9.5 9.5l5 5M14.5 9.5l-5 5"/></svg>
        </span>
        <span class="row-body"><span class="row-name">보안 경고창 '아니오'</span><span class="row-meta">AhnLab</span></span>
      </button>
      <button class="row destructive" onclick="openConfirmSheet('closeAll')">
        <span class="app-icon">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </span>
        <span class="row-body"><span class="row-name">모든 창 닫기</span><span class="row-meta">VS Code·Herdr 제외</span></span>
      </button>
      <button class="row destructive" onclick="openConfirmSheet('restart')">
        <span class="app-icon warning">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 1-2.3-5.6M20 4v5h-5"/></svg>
        </span>
        <span class="row-body"><span class="row-name">강제 다시 시작</span></span>
      </button>
      <button class="row destructive" onclick="openConfirmSheet('powerOff')">
        <span class="app-icon danger">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 3v8M6.4 6.4a8 8 0 1 0 11.2 0"/></svg>
        </span>
        <span class="row-body"><span class="row-name" style="color: var(--red)">강제 종료</span></span>
      </button>
    </div>
  </section>

  <section class="tab-pane" id="pane-settings" aria-labelledby="settingsHeading">
    <div class="pref-heading">
      <h2 id="settingsHeading">화면 설정</h2>
      <span id="prefStatus" role="status">이 기기에 자동 저장</span>
    </div>
    <div class="card pref-group">
      <div id="prefPhone">
        <h3>탭 위치</h3>
        <div class="segmented" id="tabSide" role="group" aria-label="탭 위치">
          <button data-v="left">왼쪽</button><button data-v="right">오른쪽</button><button data-v="bottom">아래</button>
        </div>
      </div>
      <div id="prefWide">
        <h3>도구 영역 위치</h3>
        <div class="segmented" id="toolSide" role="group" aria-label="도구 영역 위치">
          <button data-v="left">왼쪽</button><button data-v="right">오른쪽</button>
        </div>
      </div>
      <button class="pref-link" id="tabEdit" aria-haspopup="dialog">탭 순서와 표시<span id="prefCount"></span></button>
    </div>
    <div class="card pref-group">
      <h3>빠른 키 편집</h3>
      <button class="pref-link" id="prefTermKeys" aria-haspopup="dialog" onclick="editQuickKeys('term')">터미널<span id="prefTermCount"></span></button>
      <button class="pref-link" id="prefPcKeys" aria-haspopup="dialog" onclick="editQuickKeys('pc')">PC 창<span id="prefPcCount"></span></button>
      <h3>빠른 키 위치</h3>
      <div class="segmented" id="keySide" role="group" aria-label="빠른 키 위치">
        <button data-v="above">입력창 위</button><button data-v="below">입력창 아래</button>
      </div>
      <h3>빠른 키 버튼 위치</h3>
      <div class="segmented" id="toggleSide" role="group" aria-label="빠른 키 버튼 위치">
        <button data-v="left">왼쪽</button><button data-v="right">오른쪽</button>
      </div>
      <h3>빠른 키 표시</h3>
      <div class="segmented" id="keyRows" role="group" aria-label="빠른 키 표시">
        <button data-v="auto">전체 보기</button><button data-v="single">한 줄 스크롤</button>
      </div>
    </div>
    <button id="prefReset">화면 배치 초기화</button>
    <p class="pref-note">배치를 초기화해도 직접 고른 빠른 키는 유지됩니다.</p>
  </section>
  </div>
  </main>

  <dialog id="draftDialog" class="key-dialog" aria-labelledby="draftTitle">
    <header><h2 id="draftTitle">다른 곳에 쓰던 글</h2><button id="draftClose" autofocus>닫기</button></header>
    <p class="pref-note">보낼 곳을 바꾸면 쓰던 글이 여기에 남아요. 창을 닫거나 새로고침하면 지워집니다.</p>
    <p id="draftFeedback" role="status"></p>
    <div id="draftList"></div>
  </dialog>

  <dialog id="orderDialog" class="key-dialog" aria-labelledby="orderTitle" aria-describedby="orderHint">
    <header>
      <h2 id="orderTitle">탭 순서와 표시</h2>
      <button type="button" id="orderCancel" autofocus>취소</button>
    </header>
    <p class="pref-note" id="orderHint">손잡이를 끌거나 화살표를 눌러 옮기세요.</p>
    <ol id="orderList"></ol>
    <span class="order-feedback" role="status" id="orderStatus"></span>
    <footer>
      <button type="button" id="orderReset">기본값</button>
      <button type="button" id="orderSave">저장</button>
    </footer>
  </dialog>

  <dialog class="key-dialog" id="keyDialog" aria-labelledby="keyTitle" aria-describedby="keyHint">
    <header>
      <h2 id="keyTitle">빠른 키</h2>
      <span id="keyCount" role="status"></span>
      <button type="button" id="keyReorder" aria-haspopup="dialog">순서</button>
      <button type="button" id="keyCancel" autofocus>취소</button>
    </header>
    <p id="keyHint" role="status"></p>
    <div class="keys" id="keySelection" role="group" aria-label="빠른 키로 쓸 버튼 선택"></div>
    <p class="pref-note" id="keyWheelNote">휠 ↑·↓는 PC 마우스가 있는 곳을 스크롤해요.</p>
    <footer>
      <button type="button" id="keyReset">기본값</button>
      <button type="button" id="keyClear">모두 해제</button>
      <button type="button" id="keySave">저장</button>
    </footer>
  </dialog>

  <!-- 하단 고정 입력 막대: 입력 대상 · 자주 누르는 키 · 입력창 -->
  <div class="dock" id="dock">
    <div class="dock-context">
    <div class="dock-top">
      <button class="dock-target" id="dockTarget" onclick="openWorkspaceTab()" aria-describedby="dockTargetText" aria-label="입력 대상 바꾸기"><b>보낼 곳</b><span id="dockTargetText">작업을 선택하세요</span></button>
      <div class="segmented" id="targetSeg" role="group" aria-label="입력 대상">
        <button data-v="term" class="on" onclick="setTarget('term')">터미널</button>
        <button data-v="pc" onclick="setTarget('pc')">PC 창</button>
      </div>
    </div>
    <div class="dock-keys" id="dockKeys" role="group" aria-label="터미널 빠른 키" hidden></div>
    </div>
    <div class="voice-bar" id="voiceBar" hidden>
      <span id="voiceText" role="status"></span>
      <button type="button" id="voiceRetry" hidden>다시 보내기</button>
      <button type="button" id="voiceCancel">취소</button>
    </div>
    <div class="dock-compose">
    <button type="button" class="quick-toggle" id="quickKeysToggle" aria-controls="dockKeys" aria-expanded="false">빠른 키</button>
    <div class="field">
      <button type="button" class="attach" id="attachBtn" aria-label="사진·파일 붙이기">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"/></svg>
      </button>
      <!-- 형식을 적어 두면 아이폰이 HEIC 사진을 에이전트가 읽을 수 있는 JPEG로 바꿔 준다 -->
      <input type="file" id="attachFile" multiple hidden accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/*,.md,.csv,.json,.log,.docx,.xlsx,.pptx,.hwp,.hwpx,.zip">
      <textarea id="promptInput" rows="1" aria-label="메시지 또는 명령어" placeholder="메시지" enterkeyhint="send"
        autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
        oninput="syncSend()" onkeydown="onInputKey(event)"></textarea>
      <button type="button" class="mic" id="micBtn" aria-label="음성으로 입력" aria-pressed="false">
        <svg class="talk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>
        <svg class="stop" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="3"/></svg>
      </button>
      <button class="send" id="sendBtn" onclick="submitInput()" aria-label="보내기" disabled>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>
      </button>
    </div>
    </div>
  </div>

  <div class="toast" id="toast" aria-live="polite" role="status" aria-atomic="true"></div>

  <!-- 화면 길게 누르기(Long Press) 클릭 종류 선택 & 복사·붙여넣기 팝오버 -->
  <div class="lp-backdrop" id="lpBackdrop" onpointerdown="closeLpMenu()"></div>
  <div class="lp-menu" id="lpMenu" role="dialog" aria-label="클릭 종류 및 복사·붙여넣기">
    <div class="lp-row modes">
      <button class="lp-btn on" data-v="left" onclick="pickLpClick('left')">👆 클릭<small>모드 전환</small></button>
      <button class="lp-btn" data-v="double" onclick="pickLpClick('double')">⚡ 더블<small>모드 전환</small></button>
      <button class="lp-btn" data-v="right" onclick="pickLpClick('right')">🖱️ 우클릭<small>모드 전환</small></button>
      <button class="lp-btn" data-v="drag" onclick="pickLpClick('drag')">드래그<small>끌어 놓기</small></button>
      <button class="lp-btn" data-v="select" onclick="pickLpClick('select')">선택·복사<small>시작·끝 탭</small></button>
    </div>
    <div class="lp-sep"></div>
    <div class="lp-row">
      <button class="lp-btn act" onclick="fireLpSpotRightClick()">📍 여기우클릭<small>1회 즉시</small></button>
      <button class="lp-btn act" onclick="lpCopy()">📋 복사→폰<small>Ctrl+C</small></button>
      <button class="lp-btn act" onclick="lpPaste(false)">📥 붙여넣기<small>입력창 글</small></button>
      <button class="lp-btn act" onclick="lpPaste(true)">🔑 타이핑<small>한 줄 입력</small></button>
    </div>
  </div>

  <div class="sheet-backdrop" onclick="closeNotifySheet()"></div>
  <div class="sheet" id="notifySheet" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="sheetTitle">
    <div class="grabber"></div>
    <div id="sheetBody"></div>
  </div>

  <script>
    var liveOn = true;
    // 상태 조회와 현재 화면의 통신은 따로 본다. 한쪽의 성공으로 다른 쪽의 오류를 감추지 않는다.
    var stateProblem = '', viewProblem = '', stateReady = false;
    var hostName = '';
    var captureMode = 'text';  // 'text'(채팅) | 'mon1' | 'mon2'
    var clickType = 'left';    // 클릭, 더블클릭, 우클릭, 드래그, 선택·복사
    var inputTarget = 'term';  // 'term' | 'pc'
    var busySnap = false;
    var toastTimer = null;

    function el(id) { return document.getElementById(id); }

    function setSeg(id, value) {
      var buttons = el(id).querySelectorAll('button[data-v]');
      for (var i = 0; i < buttons.length; i++) {
        var selected = buttons[i].getAttribute('data-v') === String(value);
        buttons[i].classList.toggle('on', selected);
        buttons[i].setAttribute('aria-pressed', String(selected));
      }
    }

    function showToast(msg) {
      var t = el('toast');
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { t.classList.remove('show'); }, Math.min(6000, 1000 + String(msg).length * 60)); // 긴 안내는 읽을 만큼 오래 보여 준다
    }

    function renderStatus() {
      var dot = el('liveDot');
      var text = el('statusText');
      var problem = stateProblem || viewProblem;
      el('reconnect').hidden = !problem;
      if (problem) {
        dot.className = 'dot off';
        text.textContent = problem;
      } else if (!stateReady) {
        dot.className = 'dot';
        text.textContent = '연결 중…';
      } else if (liveOn) {
        dot.className = 'dot live';
        text.textContent = '실시간' + (hostName ? ' · ' + hostName : '');
      } else {
        dot.className = 'dot';
        text.textContent = '일시정지됨' + (hostName ? ' · ' + hostName : '');
      }
    }

    function connectionError(res) {
      var error = new Error('응답 오류');
      error.denied = res.status === 403;
      return error;
    }
    function retryConnection() {
      loadState();
      if (!window.liveControlOpen) refreshScreen();
    }

    async function postAction(payload, toastMsg) {
      if (['sendPrompt', 'key', 'scroll'].indexOf(payload.action) !== -1) {
        if (!window.AgentWorkspaceUI || !AgentWorkspaceUI.hasTarget) { showToast('입력할 열린 작업을 먼저 선택하세요.'); return null; }
        payload.terminalId = AgentWorkspaceUI.selectedTerminalId;
      }
      var data = null;
      try {
        // 전송 결과를 못 받았을 때 자동으로 다시 보내면 같은 명령이 두 번 실행될 수 있다.
        var limit = 45000 + (payload.action === 'typePcWindow' || payload.typeMode ? (payload.text || '').length * 150 : 0);
        data = await fetchT('/api/action', limit, async function (res) {
          var body = await res.json();
          if (!res.ok || !body || !body.ok) { showToast(body && body.error || '보내지 못했어요'); return null; }
          return body;
        }, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (data && toastMsg) showToast(toastMsg);
      } catch (e) {
        showToast('응답을 받지 못했어요. PC 화면을 확인한 뒤 다시 시도하세요.');
      }
      setTimeout(function () { loadState(); refreshScreen(); }, 150);
      return data;
    }

    // auto: 처음 열 때처럼 사용자가 고르지 않은 전환. 채팅 보기를 쓸 수 없으면 조용히 모니터 화면으로 돌린다.
    function setScreenMode(m, auto) {
      hideSelPin();
      if (captureMode !== m) {
        if (textState.control) textState.control.abort();
        if (snapControl) snapControl.abort();
        viewProblem = '';
        resetScreenGesture();
        closeLpMenu();
        renderStatus();
      }
      captureMode = m;
      if (m === 'mon1' || m === 'mon2') lastMonitor = m;
      else if (clickType === 'send') setClickType('left'); // 담기는 모니터 화면에서만 된다
      textState.auto = !!auto;
      setSeg('screenSeg', m);
      setSeg('fsScreenSeg', m);
      var textMode = m === 'text';
      el('fsBar').classList.toggle('reading', textMode);
      el('viewerWrap').classList.toggle('text-mode', textMode);
      el('screenToolbar').classList.toggle('text-mode', textMode);
      // 모니터 전체(화면 1·2)를 볼 때는 카톡·일반 창 입력이 바로 되도록 '클릭한 PC 창으로' 자동 전환
      setTarget(m === 'mon1' || m === 'mon2' ? 'pc' : 'term');
      if (textMode) {
        resetScreenGesture();
        textState.version = -1;
        el('placeholder').classList.add('hidden');
        refreshText();
        return;
      }
      setZoom(100); // 모니터 전체가 한눈에 보이게
      retryScreen();
    }

    // 채팅 보기를 쓸 수 없을 때. 고른 작업에 보내려던 글이 PC 창으로 가지 않게 입력 대상은 터미널로 둔다.
    function showMonitorForTerminal() {
      setScreenMode(lastMonitor);
      setTarget('term');
    }

    var tabletLayout = window.matchMedia('(min-width: 740px), (min-width: 560px) and (orientation: landscape) and (max-height: 519px)');
    var wideKeys = window.matchMedia('(min-width: 740px) and (min-height: 520px)');

    var toolLayout = document.querySelector('.remote-layout');
    var chosenTool = 'agent';
    var phoneToolsOpen = false;
    var toolOffsets = Object.create(null);

    // 기기별 배치에는 알려진 위치와 탭 이름만 저장한다. 설정은 언제나 다시 열 수 있다.
    var prefsKey = 'remote.layout.v1';
    var prefDefaults = { tabSide: 'right', toolSide: 'right', keySide: 'above', toggleSide: 'left', keyRows: 'auto' };
    var tabsById = new Map(Array.from(el('mainMenuTabs').children, function (b) { return [b.dataset.tab, b]; }));
    var initialOrder = Array.from(tabsById.keys());
    function readPrefs(saved) {
      var prefs = Object.assign({}, prefDefaults);
      Object.keys(prefDefaults).forEach(function (name) {
        if (Array.from(el(name).children).some(function (b) { return b.dataset.v === saved[name]; })) prefs[name] = saved[name];
      });
      var order = Array.isArray(saved.order) ? saved.order.filter(function (id) { return tabsById.has(id); }) : [];
      prefs.order = Array.from(new Set(order.concat(initialOrder)));
      prefs.hidden = initialOrder.filter(function (id) {
        return id !== 'settings' && Array.isArray(saved.hidden) && saved.hidden.includes(id);
      });
      return prefs;
    }
    var prefs = readPrefs({});
    try { prefs = readPrefs(JSON.parse(localStorage.getItem(prefsKey)) || {}); } catch (e) {}

    function updatePrefCounts() {
      el('prefCount').textContent = (prefs.order.length - prefs.hidden.length) + '개 표시';
      el('prefTermCount').textContent = quickLayout.term.length + '개';
      el('prefPcCount').textContent = quickLayout.pc.length + '개';
    }
    function applyPrefs() {
      var position = tabletLayout.matches ? prefs.toolSide : prefs.tabSide;
      toolLayout.classList.toggle('tools-left', position === 'left');
      toolLayout.classList.toggle('tabs-bottom', position === 'bottom');
      var tabs = el('mainMenuTabs');
      prefs.order.forEach(function (id, i) {
        var tab = tabsById.get(id);
        if (tabs.children[i] !== tab) tabs.insertBefore(tab, tabs.children[i]);
      });
      var dock = el('dock'), keys = el('dockKeys');
      dock.classList.toggle('keys-right', prefs.toggleSide === 'right');
      dock.classList.toggle('keys-single', prefs.keyRows === 'single');
      dock.classList.toggle('keys-below', prefs.keySide === 'below');
      var parent = prefs.keySide === 'below' ? dock : dock.querySelector('.dock-context');
      if (keys.parentNode !== parent) parent.appendChild(keys);
      Object.keys(prefDefaults).forEach(function (id) { setSeg(id, prefs[id]); });
      showPhoneToolState();
      updatePrefCounts();
      updateDockHeight();
    }
    function savePrefs() {
      applyPrefs();
      try {
        localStorage.setItem(prefsKey, JSON.stringify(prefs));
        el('prefStatus').textContent = '이 기기에 저장됨';
      } catch (e) {
        el('prefStatus').textContent = '이 화면에서만 적용됨';
      }
    }
    Object.keys(prefDefaults).forEach(function (id) {
      el(id).addEventListener('click', function (e) {
        var button = e.target.closest('button[data-v]');
        if (!button) return;
        prefs[id] = button.dataset.v;
        savePrefs();
      });
    });
    el('prefReset').onclick = function () {
      if (!confirm('탭 위치·순서·표시와 빠른 키 배치를 초기화할까요? 직접 고른 키는 유지됩니다.')) return;
      prefs = readPrefs({});
      savePrefs();
      setMenuTab('settings');
    };

    function showPhoneToolState() {
      var phone = !tabletLayout.matches;
      var open = !phone || phoneToolsOpen;
      toolLayout.classList.toggle('tools-open', phone && open);
      el('mainMenuTabs').querySelectorAll('.menu-tab').forEach(function (tab) {
        var active = open && tab.dataset.tab === chosenTool;
        tab.hidden = !active && prefs.hidden.includes(tab.dataset.tab);
        tab.classList.toggle('on', active);
        tab.setAttribute('aria-pressed', String(active));
        tab.setAttribute('aria-controls', 'pane-' + tab.dataset.tab);
        if (phone) tab.setAttribute('aria-expanded', String(active));
        else tab.removeAttribute('aria-expanded');
      });
    }

    // 탭을 복제하면 알림 숫자와 선택 상태가 갈라지므로 같은 요소를 옮긴다.
    function placeToolMenu() {
      var phone = !tabletLayout.matches;
      document.body.classList.toggle('phone-layout', phone);
      var parent = el(phone ? 'phoneRail' : 'toolsPanel');
      parent.prepend(el('mainMenuTabs'));
      applyPrefs();
      el('toolsPanel').scrollTop = phone ? toolOffsets[chosenTool] || 0 : 0;
      if (phone && !fsOn) window.scrollTo(0, 0);
    }
    if (tabletLayout.addEventListener) tabletLayout.addEventListener('change', placeToolMenu);
    else tabletLayout.addListener(placeToolMenu);

    function closePhoneTools() {
      if (tabletLayout.matches || !phoneToolsOpen) return;
      toolOffsets[chosenTool] = el('toolsPanel').scrollTop;
      var active = el('mainMenuTabs').querySelector('.on');
      phoneToolsOpen = false;
      showPhoneToolState();
      if (active) (active.hidden ? tabsById.get('settings') : active).focus({ preventScroll: true });
    }

    function showCmdTools(copy) {
      el('pane-cmd').classList.toggle('copy-open', copy);
      setSeg('cmdSwitch', copy ? 'copy' : 'saved');
      el('toolsPanel').scrollTop = 0;
    }

    function setMenuTab(tabName, tapped) {
      var phone = !tabletLayout.matches;
      var panel = el('toolsPanel');
      if (!tabsById.has(tabName)) return;
      if (fsOn) exitRemoteFullscreen();
      if (phone && phoneToolsOpen && chosenTool === tabName && tapped) { closePhoneTools(); return; }
      if (phone && phoneToolsOpen) toolOffsets[chosenTool] = panel.scrollTop;
      chosenTool = tabName;
      if (phone) phoneToolsOpen = true;
      panel.querySelectorAll('.tab-pane').forEach(function (pane) {
        pane.classList.toggle('on', pane.id === 'pane-' + tabName);
      });
      showPhoneToolState();
      if (tabName === 'send' && window.openTransferTab) window.openTransferTab();
      panel.scrollTop = phone && tapped ? toolOffsets[tabName] || 0 : 0;
    }

    function openWorkspaceTab() { setMenuTab('agent'); }

    function scrollToRemoteTools(node) {
      if (node === el('viewerWrap')) { closePhoneTools(); return; }
      var panel = el('toolsPanel');
      var tabs = el('mainMenuTabs');
      var top = node === tabs ? 0 : panel.scrollTop + node.getBoundingClientRect().top - panel.getBoundingClientRect().top;
      var inset = tabletLayout.matches ? tabs.offsetHeight + 8 : 0;
      var behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      panel.scrollTo({ top: Math.max(0, top - inset), behavior: behavior });
    }

    // 키패드와 하단 빠른 키는 같은 목록을 쓴다. 브라우저에는 선택한 키의 이름과 순서만 남긴다.
    var keySets = {
      term: [
        ['enter', 'Enter', '실행'], ['tab', 'Tab', '탭'], ['shifttab', '⇧ Tab', '모드 전환'], ['esc', 'Esc', '취소'],
        ['left', '←', '왼쪽'], ['up', '↑', '위'], ['down', '↓', '아래'], ['right', '→', '오른쪽'],
        ['home', 'Home', '처음'], ['end', 'End', '끝'], ['shiftleft', '⇧ ←', '왼쪽 선택'], ['shiftright', '⇧ →', '오른쪽 선택'],
        ['backspace', '⌫', '지우기'], ['delete', 'Del', '오른쪽 삭제'],
        ['upPage', 'PgUp', '이전 쪽', function () { scrollTerm('upPage'); }],
        ['downPage', 'PgDn', '다음 쪽', function () { scrollTerm('downPage'); }],
        ['yes', '예', 'y + Enter'], ['no', '아니요', 'n + Enter'], ['ctrlc', 'Ctrl+C', '작업 중단'], ['phonePaste', '폰 복사본', '입력창에', pastePhone]
      ],
      pc: [
        ['enter', 'Enter', '실행', '{ENTER}'], ['tab', 'Tab', '탭', '{TAB}'], ['shifttab', '⇧ Tab', '이전 칸', '+{TAB}'], ['esc', 'Esc', '취소', '{ESC}'],
        ['left', '←', '왼쪽', '{LEFT}'], ['up', '↑', '위', '{UP}'], ['down', '↓', '아래', '{DOWN}'], ['right', '→', '오른쪽', '{RIGHT}'],
        ['home', 'Home', '처음', '{HOME}'], ['end', 'End', '끝', '{END}'], ['backspace', '⌫', '지우기', '{BACKSPACE}'], ['delete', 'Del', '오른쪽 삭제', '{DELETE}'],
        ['all', 'Ctrl+A', '전체 선택', '^a'], ['copy', 'Ctrl+C', '복사 → 폰', doPcCopy], ['cut', 'Ctrl+X', '잘라내기', '^x'], ['paste', 'Ctrl+V', '입력창 글', function () { doPcPaste(false); }],
        ['nativePaste', 'Ctrl+V', 'PC 복사본', pastePcClipboard], ['phonePaste', '폰 복사본', '입력창에', pastePhone],
        ['undo', 'Ctrl+Z', '되돌리기', '^z'], ['redo', 'Ctrl+Y', '다시 실행', '^y'], ['save', 'Ctrl+S', '저장', '^s'],
        ['desktop', 'Win D', '바탕화면', function () { winKey('showdesktop', '모든 창 최소화 또는 복원'); }],
        ['upPage', 'PgUp', '이전 쪽', '{PGUP}'], ['downPage', 'PgDn', '다음 쪽', '{PGDN}'],
        ['wheelUp', '휠 ↑', '위로', function () { mouseWheel('up'); }], ['wheelDown', '휠 ↓', '아래로', function () { mouseWheel('down'); }]
      ]
    };
    var keyDefaults = {
      term: ['ctrlc', 'esc', 'tab', 'shifttab', 'yes', 'left', 'up', 'down', 'right', 'enter'],
      pc: ['wheelUp', 'wheelDown', 'esc', 'tab', 'backspace', 'left', 'up', 'down', 'right', 'enter']
    };
    var keyLimit = 10;
    var keyNames = { term: '터미널', pc: 'PC 창' };
    var editScope, editKeys;
    function keyStore(scope) { return 'remote.keyLayout.v1.' + scope; }
    // PC 마우스 휠은 터미널 빠른 키 편집에서 직접 고른 경우에만 표시한다.
    var optionalWheels = keySets.pc.filter(function (item) {
      return item[0] === 'wheelUp' || item[0] === 'wheelDown';
    }).map(function (item) { return [item[0], item[1], 'PC 창', item[3]]; });
    var keyChoices = { term: keySets.term.concat(optionalWheels), pc: keySets.pc };
    var quickLayout = { term: readKeys('term'), pc: readKeys('pc') };
    function findKey(scope, id) { return keyChoices[scope].find(function (item) { return item[0] === id; }); }
    function readKeys(scope) {
      try {
        var ids = JSON.parse(localStorage.getItem(keyStore(scope)));
        if (Array.isArray(ids) && ids.length && ids.length <= keyLimit && new Set(ids).size === ids.length &&
            ids.every(function (id) { return !!findKey(scope, id); })) return ids;
      } catch (e) {}
      return keyDefaults[scope].slice();
    }
    function keyButton(scope, item, kind) {
      var id = item[0], face = item[1], note = item[2], action = item[3];
      var button = document.createElement('button');
      button.type = 'button';
      button.dataset.key = id;
      button.className = kind === 'quick' ? 'dock-key' : 'key';
      if (id === 'enter' || id === 'yes') button.classList.add('tint');
      if (id === 'ctrlc') button.classList.add('danger');
      var arrow = ['left', 'right', 'up', 'down'].indexOf(id) !== -1;
      var label = arrow ? note : face + ' · ' + note;
      if (id === 'wheelUp' || id === 'wheelDown') label = 'PC 창 휠 ' + (id === 'wheelUp' ? '위로' : '아래로');
      else if (kind === 'quick' || scope === 'pc') label = keyNames[scope] + ' ' + label;
      button.setAttribute('aria-label', label);
      button.textContent = face;
      var caption = document.createElement('small');
      caption.textContent = note;
      button.appendChild(caption);
      if (kind === 'edit') {
        if (scope === 'term' && note === 'PC 창') button.title = 'PC 마우스가 있는 곳을 스크롤합니다';
        // 편집 중에는 실행용 핸들러를 등록하지 않는다.
        button.onclick = function () { toggleEditKey(id); };
      } else {
        button.onclick = function () {
          if (kind === 'quick' && scope !== inputTarget) return;
          if (typeof action === 'function') action();
          else if (scope === 'pc') pcKey(action);
          else sendKey(id, id === 'yes' || id === 'no' ? note : id === 'ctrlc' ? '작업 중단 (Ctrl+C)' : undefined);
        };
      }
      return button;
    }
    function fillKeypad(container, scope, kind) {
      container.replaceChildren();
      var items = kind === 'edit' ? keyChoices[scope] : keySets[scope];
      items.forEach(function (item) { container.appendChild(keyButton(scope, item, kind)); });
    }
    function renderQuickKeys() {
      var dock = el('dockKeys');
      var scope = inputTarget;
      dock.replaceChildren();
      dock.setAttribute('aria-label', keyNames[scope] + ' 빠른 키');
      dock.dataset.scope = scope;
      dock.scrollLeft = 0;
      var pane = el('pane-key'), pad = el(scope + 'Pad');
      if (pane.firstElementChild !== pad) pane.prepend(pad);
      dock.style.setProperty('--key-count', quickLayout[scope].length);
      quickLayout[scope].forEach(function (id) { dock.appendChild(keyButton(scope, findKey(scope, id), 'quick')); });
      updateDockHeight();
    }
    function refreshEditKeys() {
      el('keySelection').querySelectorAll('.key').forEach(function (button) {
        var n = editKeys.indexOf(button.dataset.key) + 1;
        button.setAttribute('aria-pressed', String(n > 0));
        if (n) button.dataset.order = n; else delete button.dataset.order;
      });
      el('keyCount').textContent = editKeys.length + ' / ' + keyLimit;
      el('keySave').disabled = !editKeys.length;
      el('keyReorder').disabled = editKeys.length < 2;
      el('keyHint').textContent = editKeys.length === keyLimit ? '번호는 표시 순서예요. 선택한 키를 누르면 빠집니다.' : '누른 순서대로 추가됩니다. 다시 누르면 빠집니다.';
    }
    function toggleEditKey(id) {
      var index = editKeys.indexOf(id);
      if (index !== -1) editKeys.splice(index, 1);
      else if (editKeys.length < keyLimit) editKeys.push(id);
      else {
        el('keyHint').textContent = '한 자리만 비워 주세요. 선택한 키를 누르면 빠집니다.';
        return;
      }
      refreshEditKeys();
    }
    // 목록 편집 중에는 실제 탭이나 입력 키를 누르지 않도록 별도 버튼으로 그린다.
    var orderList = el('orderList'), orderDialog = el('orderDialog');
    var orderingTabs, ordered, hiddenTabs, orderDrag;
    function openOrderDialog(tabs) {
      orderingTabs = tabs;
      ordered = (tabs ? prefs.order : editKeys).slice();
      hiddenTabs = new Set(prefs.hidden);
      el('orderTitle').textContent = tabs ? '탭 순서와 표시' : '빠른 키 순서';
      el('orderReset').textContent = tabs ? '기본값' : '순서 되돌리기';
      el('orderSave').textContent = tabs ? '저장' : '적용';
      el('orderHint').textContent = '손잡이를 끌거나 화살표를 눌러 옮기세요.' +
        (tabs ? ' 표시를 누르면 탭을 숨길 수 있어요.' : ' 적용 후 편집창에서 저장하세요.');
      el('orderStatus').textContent = '';
      orderDrag = null;
      drawOrder();
      orderDialog.showModal();
      orderList.scrollTop = 0;
    }
    function orderLabel(id) {
      return orderingTabs ? tabsById.get(id).querySelector('span').textContent : findKey(editScope, id)[1];
    }
    function drawOrder() {
      orderList.replaceChildren();
      ordered.forEach(function (id, i) {
        var li = document.createElement('li');
        li.dataset.index = i;
        li.innerHTML = '<span class="order-grip" aria-hidden="true"></span><span class="order-label"></span>';
        var label = li.querySelector('.order-label');
        label.textContent = orderLabel(id);
        if (!orderingTabs) {
          var note = document.createElement('small');
          note.textContent = findKey(editScope, id)[2];
          label.appendChild(note);
        }
        function control(text, action) {
          var b = document.createElement('button');
          b.type = 'button';
          b.textContent = text;
          b.setAttribute('aria-label', orderLabel(id) + ' ' + action);
          li.appendChild(b);
          return b;
        }
        if (orderingTabs && id !== 'settings') {
          var eye = control('', '탭 표시');
          function showVisibility() {
            eye.textContent = hiddenTabs.has(id) ? '숨김' : '표시';
            eye.setAttribute('aria-pressed', String(!hiddenTabs.has(id)));
          }
          eye.onclick = function () {
            if (hiddenTabs.has(id)) hiddenTabs.delete(id); else hiddenTabs.add(id);
            showVisibility();
          };
          showVisibility();
        }
        [-1, 1].forEach(function (step) {
          var b = control(step < 0 ? '↑' : '↓', step < 0 ? '앞으로' : '뒤로');
          b.dataset.step = step;
          b.disabled = i + step < 0 || i + step >= ordered.length;
          b.onclick = function () { moveItem(i, i + step, step); };
        });
        orderList.appendChild(li);
      });
    }
    function moveItem(from, to, step) {
      if (from === to || to < 0 || to >= ordered.length) return;
      var id = ordered.splice(from, 1)[0];
      ordered.splice(to, 0, id);
      var top = orderList.scrollTop;
      drawOrder();
      orderList.scrollTop = top;
      var li = orderList.children[to];
      if (step) {
        var next = li.querySelector('button[data-step="' + step + '"]:enabled') || li.querySelector('button[data-step]:enabled');
        if (next) next.focus({ preventScroll: true });
      }
      li.scrollIntoView({ block: 'nearest' });
      el('orderStatus').textContent = orderLabel(id) + ' ' + (to + 1) + '번째';
    }
    // 터치 드래그 직후 브라우저 제스처 잔여로 다음 버튼 탭이 누락되지 않도록 손잡이에서 기본 터치를 막는다.
    orderList.addEventListener('touchstart', function (e) {
      if (e.target.closest('.order-grip')) e.preventDefault();
    }, { passive: false });
    orderList.addEventListener('pointerdown', function (e) {
      if (!e.isPrimary || e.button !== 0 || !e.target.closest('.order-grip')) return;
      e.preventDefault();
      var row = e.target.closest('li');
      orderDrag = { pointer: e.pointerId, from: Number(row.dataset.index), row: row };
      orderList.setPointerCapture(e.pointerId);
      row.classList.add('drop');
    });
    orderList.addEventListener('pointermove', function (e) {
      if (!orderDrag || orderDrag.pointer !== e.pointerId) return;
      var box = orderList.getBoundingClientRect();
      if (e.clientY < box.top + 20) orderList.scrollTop -= 12;
      if (e.clientY > box.bottom - 20) orderList.scrollTop += 12;
      var hit = document.elementFromPoint(box.left + box.width / 2, clamp(e.clientY, box.top + 5, box.bottom - 5));
      var row = hit && hit.closest('#orderList li');
      if (!row || row === orderDrag.row) return;
      orderDrag.row.classList.remove('drop');
      orderDrag.row = row;
      row.classList.add('drop');
    });
    function endOrderDrag(e) {
      if (!orderDrag || orderDrag.pointer !== e.pointerId) return;
      var drag = orderDrag;
      orderDrag = null;
      drag.row.classList.remove('drop');
      if (e.type === 'pointerup') moveItem(drag.from, Number(drag.row.dataset.index));
    }
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (type) { orderList.addEventListener(type, endOrderDrag); });
    el('tabEdit').onclick = function () { openOrderDialog(true); };
    el('keyReorder').onclick = function () { openOrderDialog(false); };
    el('orderCancel').onclick = function () { orderDialog.close(); };
    el('orderReset').onclick = function () {
      ordered = orderingTabs ? initialOrder.slice() : editKeys.slice();
      hiddenTabs.clear();
      drawOrder();
    };
    el('orderSave').onclick = function () {
      orderDialog.close();
      if (orderingTabs) {
        prefs.order = ordered.slice();
        prefs.hidden = Array.from(hiddenTabs);
        savePrefs();
      } else {
        editKeys = ordered.slice();
        refreshEditKeys();
      }
    };

    function editQuickKeys(scope) {
      editScope = scope;
      editKeys = quickLayout[scope].slice();
      el('keyTitle').textContent = keyNames[scope] + ' 빠른 키';
      el('keyWheelNote').hidden = scope !== 'term';
      fillKeypad(el('keySelection'), scope, 'edit');
      refreshEditKeys();
      el('keyDialog').showModal();
      el('keySelection').scrollTop = 0;
    }
    el('keyReset').onclick = function () { editKeys = keyDefaults[editScope].slice(); refreshEditKeys(); };
    el('keyClear').onclick = function () { editKeys = []; refreshEditKeys(); };
    el('keyCancel').onclick = function () { el('keyDialog').close(); };
    el('keySave').onclick = function () {
      if (!editKeys.length) return;
      quickLayout[editScope] = editKeys.slice();
      updatePrefCounts();
      var saved = true;
      try { localStorage.setItem(keyStore(editScope), JSON.stringify(editKeys)); } catch (e) { saved = false; }
      el('keyDialog').close();
      if (editScope === inputTarget) {
        renderQuickKeys();
        // 설정에서 키를 고쳐도 기존의 접힘 상태를 유지한다.
        if (chosenTool !== 'settings' && el('dockKeys').hidden) el('quickKeysToggle').click();
      }
      showToast(keyNames[editScope] + (saved ? ' 빠른 키를 저장했어요' : ' 빠른 키를 이 화면에서만 적용했어요'));
    };
    fillKeypad(el('termKeys'), 'term', 'pad');
    fillKeypad(el('pcKeys'), 'pc', 'pad');
    renderQuickKeys();

    // 휴대폰·패드 배치별로 마지막 빠른 키 펼침 상태를 기억한다.
    (function setupQuickKeys() {
      var button = el('quickKeysToggle');
      var keys = el('dockKeys');
      function storageKey() { return 'remote.quickKeys.' + (wideKeys.matches ? 'wide' : 'compact'); }
      function show(open) {
        keys.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
      }
      function restore() {
        var saved = null;
        try { saved = localStorage.getItem(storageKey()); } catch (e) {}
        show(saved === null ? wideKeys.matches : saved === 'true');
      }
      button.onclick = function () {
        show(keys.hidden);
        updateDockHeight();
        try { localStorage.setItem(storageKey(), String(!keys.hidden)); } catch (e) {}
      };
      if (wideKeys.addEventListener) wideKeys.addEventListener('change', restore);
      else wideKeys.addListener(restore);
      restore();
    })();

    // 하단 입력 막대 높이(입력창 줄 수에 따라 변함)만큼 본문·알림 위치를 띄운다
    function updateDockHeight() {
      document.documentElement.style.setProperty('--dock-h', el('dock').offsetHeight + 'px');
    }
    (function trackDockHeight() {
      var dock = el('dock');
      updateDockHeight();
      if (window.ResizeObserver) new ResizeObserver(updateDockHeight).observe(dock);
      else window.addEventListener('resize', updateDockHeight);
      var viewport = window.visualViewport;
      if (!viewport) return;
      function placeAboveKeyboard() {
        var field = document.activeElement;
        var editingTool = !tabletLayout.matches && field && field.matches('input, textarea') && el('toolsPanel').contains(field);
        var editing = (field === el('promptInput') || editingTool) && Math.abs(viewport.scale - 1) < 0.02;
        var offset = editing ? Math.max(0, document.documentElement.clientHeight - viewport.height - viewport.offsetTop) : 0;
        document.documentElement.style.setProperty('--ime-offset', Math.round(offset) + 'px');
      }
      viewport.addEventListener('resize', placeAboveKeyboard);
      viewport.addEventListener('scroll', placeAboveKeyboard);
      document.addEventListener('focusin', placeAboveKeyboard);
      document.addEventListener('focusout', function () { requestAnimationFrame(placeAboveKeyboard); });
    })();

    function sendQuickCmd(cmdText, label) {
      postAction({ action: 'sendPrompt', text: cmdText }, label || (cmdText + ' 전송'));
    }

    var CUSTOM_CMDS_KEY = 'vscode_remote_custom_cmds_v1';
    function getCustomCmds() {
      try {
        var raw = localStorage.getItem(CUSTOM_CMDS_KEY);
        var arr = raw ? JSON.parse(raw) : null;
        if (Array.isArray(arr)) return arr;
      } catch (e) {}
      return ['/compact', '/clear'];
    }
    function saveCustomCmds(arr) {
      try { localStorage.setItem(CUSTOM_CMDS_KEY, JSON.stringify(arr)); } catch (e) {}
    }
    function renderCustomCmds() {
      var wrap = el('customCmdList');
      if (!wrap) return;
      wrap.innerHTML = '';
      var arr = getCustomCmds();
      arr.forEach(function (cmd, idx) {
        var chip = document.createElement('div');
        chip.className = 'custom-chip';
        var txt = document.createElement('button');
        txt.type = 'button';
        txt.textContent = cmd;
        var del = document.createElement('button');
        del.type = 'button';
        del.setAttribute('aria-label', cmd + ' 삭제');
        del.className = 'del';
        del.textContent = '×';
        del.onclick = function () {
          var next = getCustomCmds().filter(function (_, i) { return i !== idx; });
          saveCustomCmds(next);
          renderCustomCmds();
          showToast('명령어를 삭제했어요');
        };
        txt.onclick = function () { sendQuickCmd(cmd, cmd + ' 전송'); };
        chip.appendChild(txt);
        chip.appendChild(del);
        wrap.appendChild(chip);
      });
    }
    function addCustomCmd() {
      var inp = el('customCmdInput');
      if (!inp) return;
      var val = inp.value.trim();
      if (!val) return;
      var arr = getCustomCmds();
      if (arr.indexOf(val) === -1) {
        arr.push(val);
        saveCustomCmds(arr);
      } else { showToast('이미 등록된 명령어예요'); return; }
      inp.value = '';
      renderCustomCmds();
      showToast('자주 쓰는 명령어에 추가됨');
    }

    var CLICK_LABELS = { left: '클릭', double: '더블', right: '우클릭', select: '선택·복사', drag: '드래그', send: '담기' };
    var lastMonitor = 'mon1';
    var sendTapBusy = false;
    var selStart = null;

    function updateScreenHint() {
      el('screenHint').textContent = clickType === 'send' ? '보낼 파일이나 폴더를 누르세요. 끝나면 [클릭]을 누르세요.'
        : clickType === 'drag' ? '화면 위에서 끌고 손을 떼면 PC에 반영돼요.'
        : selStart ? '복사할 구간의 끝점을 눌러 주세요.'
        : clickType === 'select' ? '복사할 구간의 시작점을 눌러 주세요.'
        : '화면을 길게 누르면 조작 메뉴가 열려요.';
    }

    function hideSelPin() {
      selStart = null;
      el('selPin').style.display = 'none';
      updateScreenHint();
    }

    function setClickType(t) {
      resetScreenGesture();
      clickType = t;
      hideSelPin();
      setSeg('clickSeg', t);
      setSeg('lpMenu', t);
      el('tfTap').setAttribute('aria-pressed', String(t === 'send'));
      el('tfTap').textContent = t === 'send' ? '모니터 화면에서 눌러 담는 중 · 끄기' : '모니터 화면에서 눌러 담기 (Shift+우클릭)';
      var dragging = t === 'drag';
      el('imgBox').classList.toggle('is-drag-mode', dragging);
      el('fsClickBtn').textContent = dragging ? '클릭 전환' : CLICK_LABELS[t];
      el('fsDragBtn').classList.toggle('drag-on', dragging);
      el('fsDragBtn').setAttribute('aria-pressed', String(dragging));
    }

    function toggleScreenDrag() { setClickType(clickType === 'drag' ? 'left' : 'drag'); }

    function cycleClickType() {
      setClickType(clickType === 'left' ? 'double' : clickType === 'double' ? 'right' : clickType === 'right' ? 'select' : 'left');
    }

    function startPartialSelect() {
      // 채팅에서는 마우스로 구간을 지정할 수 없다. 입력 대상은 바꾸지 않는다.
      if (captureMode === 'text') {
        var target = inputTarget;
        setScreenMode(lastMonitor);
        setTarget(target);
      }
      setClickType('select');
      if (!tabletLayout.matches) scrollToRemoteTools(el('viewerWrap'));
      showToast('화면에 ①시작점과 ②끝점을 차례로 터치하세요');
    }

    // 'PC에서 보냄'에서 켜면, 모니터 화면에서 누른 파일이 Shift+우클릭 메뉴로 바로 담긴다
    function toggleSendTap() {
      if (clickType === 'send') { setClickType('left'); return; }
      if (captureMode !== 'mon1' && captureMode !== 'mon2') setScreenMode(lastMonitor);
      setClickType('send');
      if (!tabletLayout.matches) scrollToRemoteTools(el('viewerWrap'));
      showToast('모니터 화면에서 보낼 파일을 누르세요');
    }

    async function sendTappedItem(relX, relY) {
      if (sendTapBusy) return; // 메뉴가 열려 있는 동안 또 누르면 엉뚱한 곳이 눌린다
      sendTapBusy = true;
      try {
        showToast('담는 중…');
        var data = await postAction({ action: 'sendItem', mode: captureMode, relX: relX, relY: relY });
        if (!data || !data.result) return;
        var r = data.result;
        showToast(r.sent ? 'PC에서 보냄에 담았어요'
          : r.reason === 'NOITEM' || r.reason === 'NOMENU' ? '탐색기나 바탕화면의 파일을 눌러 주세요'
          : r.reason === 'MENUOPEN' ? '열린 메뉴에서 옮기기를 직접 눌러 주세요'
          : r.blockedBy ? '관리자 권한 창(' + r.blockedBy + ')이 막고 있어요' : 'PC에서 담지 못했어요');
        if (r.reason === 'MENUOPEN') setClickType('left');
        if (r.sent) setTimeout(loadState, 700);
      } finally { sendTapBusy = false; }
    }

    var lpSpot = null;
    function openLpMenu(clientX, clientY) {
      lpSpot = screenPoint(clientX, clientY);
      setSeg('lpMenu', clickType);
      var m = el('lpMenu');
      el('lpBackdrop').classList.add('open');
      m.classList.add('open');
      var gap = 8;
      var above = clientY - m.offsetHeight - gap;
      m.style.left = clamp(clientX - m.offsetWidth / 2, gap, window.innerWidth - m.offsetWidth - gap) + 'px';
      m.style.top = clamp(above >= gap ? above : clientY + gap, gap, window.innerHeight - m.offsetHeight - gap) + 'px';
    }

    function closeLpMenu() {
      el('lpBackdrop').classList.remove('open');
      el('lpMenu').classList.remove('open');
    }

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (el('lpMenu').classList.contains('open')) closeLpMenu();
      else if (fsOn) exitRemoteFullscreen();
      else if (!window.liveControlOpen && !document.querySelector('dialog[open]') && !document.body.classList.contains('sheet-open')) closePhoneTools();
    });

    function pickLpClick(t) {
      setClickType(t);
      closeLpMenu();
      showToast(CLICK_LABELS[t] + ' 모드로 전환됨');
    }

    function fireLpSpotRightClick() {
      var s = lpSpot;
      closeLpMenu();
      if (!s) return;
      postAction({ action: 'mouseClick', mode: captureMode, relX: s.relX, relY: s.relY, clickType: 'right' }, '우클릭 전송');
    }

    var clipboardBusy = false;
    function syncClipboard() {
      var input = el('promptInput'), empty = !input.value;
      el('draftState').textContent = clipboardBusy ? '처리 중…' : empty ? '비어 있음' :
        input.selectionStart !== input.selectionEnd ? '일부 선택됨' : '작성 중';
      document.querySelectorAll('#pane-cmd .clip-btn').forEach(function (button) {
        button.disabled = clipboardBusy || sendingInput || (empty && button.hasAttribute('data-draft'));
      });
    }
    el('promptInput').addEventListener('select', syncClipboard);
    el('promptInput').addEventListener('selectionchange', syncClipboard);

    async function clipboardTask(run) {
      if (clipboardBusy || sendingInput) { showToast('이전 입력을 처리하고 있어요.'); return; }
      clipboardBusy = true;
      syncSend();
      try { await run(); }
      finally { clipboardBusy = false; syncSend(); }
    }

    function clearPromptInput() {
      var input = el('promptInput');
      if (!input.value || !confirm('입력창에 작성한 글을 모두 지울까요?')) return;
      input.value = '';
      syncSend();
      showToast('입력창을 비웠어요.');
    }

    // 응답이 오는 동안 바꾼 초안은 그대로 둔다. PC에서 가져온 글은 선택한 부분도 지우지 않는다.
    function draftAtCursor() {
      var input = el('promptInput');
      return { id: promptDrafts.active.id, value: input.value, start: input.selectionStart, end: input.selectionEnd };
    }
    function insertClipboard(draft, text, replaceSelection) {
      var input = el('promptInput');
      if (promptDrafts.active.id !== draft.id || input.value !== draft.value) return false;
      input.setRangeText(text, replaceSelection ? draft.start : draft.end, draft.end, 'end');
      input.scrollTop = input.scrollHeight;
      syncSend();
      return true;
    }
    function pastePhone() {
      return clipboardTask(async function () {
        var draft = draftAtCursor(), text;
        try { text = await navigator.clipboard.readText(); }
        catch (_) {
          showToast('폰에서 읽지 못했어요. 입력창을 길게 눌러 붙여넣기를 선택하세요.');
          return;
        }
        if (!text) { showToast('폰에 복사된 글이 없어요.'); return; }
        showToast(insertClipboard(draft, text, true) ? '입력창에 붙였어요.' : '작성 중인 글이 바뀌어 붙여넣기를 멈췄어요.');
      });
    }
    function copyDraft() {
      return clipboardTask(async function () {
        var draft = draftAtCursor(), selected = draft.start !== draft.end;
        var text = selected ? draft.value.slice(draft.start, draft.end) : draft.value;
        if (!text) { showToast('입력창이 비어 있어요.'); return; }
        try {
          await copyText(text);
          showToast(selected ? '선택한 글을 폰에 복사했어요.' : '입력창 글을 폰에 복사했어요.');
        } catch (_) { showToast('입력창의 글을 길게 눌러 복사를 선택하세요.'); }
      });
    }

    function doSelectAll() {
      postAction({ action: 'pcKey', key: '^a' }, 'PC 전체 선택 키를 보냈어요.');
    }
    function doPcCopy() { return receivePcText({ action: 'pcCopy' }, true); }
    function readPcClipboard() { return receivePcText({ action: 'getClipboard' }, false); }
    function receivePcText(payload, toPhone) {
      return clipboardTask(async function () {
        var draft = draftAtCursor();
        var request = postAction(payload);
        // 사파리의 탭 제스처가 유효한 동안 쓰기를 시작한다. 실패하거나 빈 응답이면 폰의 기존 글을 유지한다.
        var received = request.then(function (data) {
          var result = data && data.result;
          if (!result || result.dragged === false || typeof result.text !== 'string' || !result.text) throw new Error('복사할 글 없음');
          return result.text;
        });
        var copied = toPhone && copyText(received).then(function () { return true; }, function () { return false; });
        var text;
        try { text = await received; }
        catch (_) {
          if (await request) showToast(toPhone ? '새로 복사한 글이 없어요. PC에서 글을 선택해 주세요.' : 'PC에 복사된 글이 없어요.');
          return;
        }
        var inserted = insertClipboard(draft, text, false);
        if (!toPhone) showToast(inserted ? 'PC 복사본을 입력창에 넣었어요.' : '작성 중인 글이 바뀌어 가져오기를 멈췄어요.');
        else if (await copied) showToast(inserted ? '폰에 복사하고 입력창에 넣었어요.' : '폰에 복사했어요. 수정 중인 글은 그대로 뒀어요.');
        else showToast(inserted ? '입력창에만 넣었어요. 폰에 복사를 눌러 주세요.' : 'PC에서 복사했어요. PC 복사본 읽기를 눌러 주세요.');
      });
    }

    function pastePcClipboard() {
      return clipboardTask(async function () {
        await postAction({ action: 'pcPaste', source: 'pc' }, 'PC 복사본 붙여넣기 키를 보냈어요.');
      });
    }
    function doPcPaste(typeMode) {
      return clipboardTask(async function () {
        var text = el('promptInput').value;
        if (!text) { showToast('먼저 입력창에 글을 넣어 주세요.'); return; }
        if (typeMode && /[\\x00-\\x1f\\x7f]/.test(text)) {
          showToast('한 줄 타이핑에는 탭과 줄바꿈을 넣을 수 없어요. 붙여넣기를 사용하세요.');
          return;
        }
        if (/[\\r\\n]/.test(text) && !confirm('줄바꿈이 있어 PC에서 명령이 실행될 수 있어요. 마지막으로 누른 PC 창에 붙일까요?')) return;
        await postAction({ action: 'pcPaste', text: text, typeMode: !!typeMode },
          typeMode ? '엔터 없이 PC에 입력했어요.' : '입력창 글을 PC에 복사하고 붙여넣기 키를 보냈어요.');
      });
    }

    function lpSelectAll() { closeLpMenu(); doSelectAll(); }
    function lpCopy() { closeLpMenu(); doPcCopy(); }
    function lpPaste(typeMode) { closeLpMenu(); doPcPaste(typeMode); }

    // 일반 화면과 전체화면의 확대 배율은 따로 기억한다 (전체화면은 '맞춤'부터 시작)
    var fsOn = false;
    var normalZoom = 175;
    var fsZoom = 'fit'; // 'fit' | 175 | 240

    function setZoom(pct) {
      normalZoom = pct;
      setSeg('zoomSeg', pct);
      applyZoom();
    }

    function applyZoom() {
      resetScreenGesture();
      var fit = fsOn && fsZoom === 'fit';
      el('viewerWrap').classList.toggle('fit', fit);
      el('imgBox').style.width = fit ? '' : (fsOn ? fsZoom : normalZoom) + '%';
      el('fsZoomBtn').textContent = fsZoom === 'fit' ? '맞춤' : (fsZoom / 100) + '×';
    }

    function cycleFsZoom() {
      fsZoom = fsZoom === 'fit' ? 175 : fsZoom === 175 ? 240 : 'fit';
      applyZoom();
    }

    // 조작창의 손잡이에서 시작한 동작만 처리한다. 원격 화면의 클릭이나 끌기와 섞이지 않는다.
    function makeFloatingControls(area, grip, reveal, toggle, moved) {
      var box = grip.closest('.float-box');
      var drag, x = 0.5, y = 1;
      function place(nextX, nextY) {
        x = clamp(nextX, 0, 1);
        y = clamp(nextY, 0, 1);
        area.style.setProperty('--fx', x * 100 + '%');
        area.style.setProperty('--fy', y * 100 + '%');
        if (moved) moved();
      }
      function bind(handle, tap) {
        var dragged = false;
        handle.addEventListener('pointerdown', function (e) {
          if (e.button !== 0 || !e.isPrimary || drag) return;
          dragged = false;
          // 포인터와 같은 좌표계에서 이동 범위를 잰다. 보정 전 크기를 쓰면 확대할수록 손잡이가 느려진다.
          var bounds = area.getBoundingClientRect(), rect = box.getBoundingClientRect();
          drag = { id: e.pointerId, px: e.clientX, py: e.clientY, x: x, y: y,
            w: bounds.width - rect.width, h: bounds.height - rect.height,
            threshold: 5 / (window.visualViewport && visualViewport.scale || 1) };
          handle.setPointerCapture(e.pointerId);
          e.preventDefault();
        });
        handle.addEventListener('pointermove', function (e) {
          if (!drag || drag.id !== e.pointerId) return;
          var dx = e.clientX - drag.px, dy = e.clientY - drag.py;
          if (!dragged && Math.hypot(dx, dy) < drag.threshold) return;
          dragged = true;
          place(drag.w > 0 ? drag.x + dx / drag.w : x, drag.h > 0 ? drag.y + dy / drag.h : y);
        });
        function end(e) { if (drag && drag.id === e.pointerId) drag = null; }
        ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (type) { handle.addEventListener(type, end); });
        handle.addEventListener('click', function (e) {
          if (!dragged || !e.detail) tap();
          dragged = false;
        });
      }
      bind(grip, function () { place(x, y > 0.5 ? 0 : 1); });
      bind(reveal, function () { toggle(false); });
      return function (fold) {
        drag = null;
        area.classList.toggle('folded', fold);
        box.scrollTop = 0;
        if (moved) moved();
      };
    }

    // 브라우저가 확대한 만큼 조작창만 줄인다. 화면을 옆으로 밀 때도 보이는 영역을 따라간다.
    // 세로 위치는 키보드를 반영해 전체화면과 직접 조작에서 각각 맞춘다.
    function fitControlLayer(layer, viewport) {
      var scale = viewport && viewport.scale || 1;
      var width = viewport ? viewport.width : innerWidth;
      var height = viewport ? viewport.height : innerHeight;
      layer.style.width = width * scale + 'px';
      layer.style.height = height * scale + 'px';
      layer.style.transform = 'translateX(' + (viewport ? viewport.offsetLeft : 0) + 'px) scale(' + 1 / scale + ')';
      return scale;
    }

    function fitFsViewport() {
      if (!fsOn) return;
      var vv = window.visualViewport;
      var scale = fitControlLayer(el('fsLayer'), vv);
      var top = vv ? vv.offsetTop : 0;
      var height = vv ? vv.height : innerHeight;
      document.body.style.setProperty('--fs-height', height + 'px');
      document.body.style.setProperty('--fs-top', top + 'px');
      var panel = el('fsPanel');
      if (el('promptInput') === document.activeElement && panel.clientHeight < panel.scrollHeight) {
        panel.scrollTop = panel.scrollHeight;
      }
      var rect = panel.getBoundingClientRect();
      var cover = !el('fsArea').classList.contains('folded') && rect.bottom >= top + height - 60 / scale
        ? Math.min(height * 0.72, top + height - rect.top) : 0;
      document.body.style.setProperty('--fs-cover', cover + 'px');
      if (captureMode === 'text' && followLatest && !textState.hasNew) scrollTextToBottom();
    }
    if (window.visualViewport) {
      visualViewport.addEventListener('resize', fitFsViewport);
      visualViewport.addEventListener('scroll', fitFsViewport);
    }
    if (window.ResizeObserver) new ResizeObserver(fitFsViewport).observe(el('fsPanel'));
    window.addEventListener('resize', fitFsViewport);
    var foldFs = makeFloatingControls(el('fsArea'), el('fsMove'), el('fsReveal'), setFsBarHidden, fitFsViewport);
    var dockHome = el('dock').parentNode;
    var dockNext = el('dock').nextSibling;
    function toggleFsCompose() {
      var editing = el('fsPanel').classList.toggle('editing');
      el('fsCompose').setAttribute('aria-expanded', String(editing));
      if (editing) {
        el('promptInput').focus({ preventScroll: true });
        el('fsPanel').scrollTop = el('fsPanel').scrollHeight;
      }
      else el('promptInput').blur();
      fitFsViewport();
    }

    function setFsBarHidden(hidden) {
      if (hidden) el('promptInput').blur();
      foldFs(hidden);
      if (fsOn && document.body.classList.contains('fs')) {
        document.querySelector(hidden ? '.fs-reveal' : '#fsScreenSeg .on').focus({ preventScroll: true });
      }
    }

    function enterFullscreen() {
      fsOn = true;
      fsZoom = 'fit';
      setFsBarHidden(false);
      document.body.classList.add('fs');
      el('fsPanel').appendChild(el('dock'));
      fitFsViewport();
      setBackgroundInert('.nav, .screen-switch, #screenToolbar, #toolsPanel, #phoneRail', true);
      el('fsScreenSeg').querySelector('.on').focus({ preventScroll: true });
      applyZoom();
      // 아이패드·안드로이드처럼 지원하는 곳에서는 브라우저 주소창까지 숨긴다
      var root = document.documentElement;
      var req = root.requestFullscreen || root.webkitRequestFullscreen;
      if (req) {
        try { var p = req.call(root); if (p && p.catch) p.catch(function () {}); } catch (e) {}
      }
      refreshScreen();
    }

    function exitRemoteFullscreen() {
      if (!fsOn) return;
      fsOn = false;
      el('promptInput').blur();
      dockHome.insertBefore(el('dock'), dockNext);
      el('fsPanel').classList.remove('editing');
      el('fsCompose').setAttribute('aria-expanded', 'false');
      document.body.classList.remove('fs');
      updateDockHeight();
      setBackgroundInert('.nav, .screen-switch, #screenToolbar, #toolsPanel, #phoneRail', false);
      el('screenToolbar').querySelector('.icon-btn').focus({ preventScroll: true });
      if (captureMode !== 'text') el('viewerWrap').scrollTop = 0;
      applyZoom();
      var exit = document.exitFullscreen || document.webkitExitFullscreen;
      if ((document.fullscreenElement || document.webkitFullscreenElement) && exit) {
        try { var p = exit.call(document); if (p && p.catch) p.catch(function () {}); } catch (e) {}
      }
    }

    // 뒤로 가기 제스처나 Esc로 브라우저 전체화면이 풀리면 화면 덮개도 같이 닫는다
    function onNativeFsChange() {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) exitRemoteFullscreen();
    }
    document.addEventListener('fullscreenchange', onNativeFsChange);
    document.addEventListener('webkitfullscreenchange', onNativeFsChange);

    function setTarget(t) {
      var changed = t !== inputTarget;
      inputTarget = t;
      if (changed) {
        renderQuickKeys();
        if (el('pane-key').classList.contains('on') && !fsOn) {
          el('toolsPanel').scrollTop = 0;
          toolOffsets.key = 0;
        }
      }
      setSeg('targetSeg', t);
      el('attachBtn').hidden = t !== 'term'; // PC 창에는 경로가 글자로만 들어가므로 에이전트에게 보낼 때만 쓴다
      el('promptInput').placeholder = t === 'term' ? '메시지' : 'PC 창에 입력';
      // PC 창으로 보낼 때는 '보낼 곳'이 작업이 아니라 마지막으로 누른 PC 창이다
      el('dockTarget').classList.toggle('pc-mode', t === 'pc');
      if (t === 'pc') el('dockTarget').classList.remove('is-missing');
      if (t === 'pc') {
        el('dockTargetText').textContent = '마지막으로 누른 창';
        promptDrafts.select(null, 'PC 창');
      }
      else if (window.AgentWorkspaceUI) AgentWorkspaceUI.refreshTarget();
    }

    // 사파리에서 화면 갱신 중에도 탭이 들어가도록 포인터를 뗄 때 동작을 판정한다.
    var screenGesture = null;
    var lpTimer = null;

    function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

    function screenPoint(x, y, limitToViewer) {
      if (!el('placeholder').classList.contains('hidden')) return null;
      var rect = el('screenImg').getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      if (limitToViewer) {
        var viewer = el('viewerWrap').getBoundingClientRect();
        x = clamp(x, Math.max(0, viewer.left, rect.left), Math.min(window.innerWidth, viewer.right, rect.right));
        y = clamp(y, Math.max(0, viewer.top, rect.top), Math.min(window.innerHeight, viewer.bottom, rect.bottom));
      } else if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
        return null;
      }
      return { relX: clamp((x - rect.left) / rect.width, 0, 1), relY: clamp((y - rect.top) / rect.height, 0, 1) };
    }

    function clearLpTimer() {
      if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
    }

    function resetScreenGesture() {
      clearLpTimer();
      if (!screenGesture) return;
      var id = screenGesture.id;
      screenGesture = null;
      var box = el('imgBox');
      if (box.hasPointerCapture(id)) box.releasePointerCapture(id);
      box.classList.remove('is-dragging');
      el('dragTrack').hidden = true;
    }

    function showScreenDrag(from, to) {
      var box = el('imgBox');
      var rect = el('screenImg').getBoundingClientRect();
      var dx = (to.relX - from.relX) * rect.width;
      var dy = (to.relY - from.relY) * rect.height;
      var track = el('dragTrack');
      track.style.left = (from.relX * 100) + '%';
      track.style.top = (from.relY * 100) + '%';
      track.style.width = Math.hypot(dx, dy) + 'px';
      track.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)';
      track.hidden = false;
      box.classList.add('is-dragging');
    }

    async function dragOnPc(mode, from, to) {
      var data = await postAction({
        action: 'mouseDrag', mode: mode, copy: false,
        relX1: from.relX, relY1: from.relY, relX2: to.relX, relY2: to.relY
      });
      if (!data) return;
      if (data.result && data.result.dragged) showToast('PC에 드래그를 보냈어요');
      else if (data.result && data.result.blockedBy) showToast('PC 창(' + data.result.blockedBy + ')에서 드래그가 차단됐어요');
      else showToast('PC에서 드래그하지 못했어요');
    }

    (function bindScreenTap() {
      var box = el('imgBox');
      box.addEventListener('pointerdown', function (e) {
        resetScreenGesture();
        if (!e.isPrimary || e.button !== 0) return;
        var start = screenPoint(e.clientX, e.clientY);
        if (!start) return;
        var gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, start: start, mode: captureMode };
        screenGesture = gesture;
        if (clickType === 'drag') {
          box.setPointerCapture(e.pointerId);
          return;
        }
        lpTimer = setTimeout(function () {
          if (screenGesture !== gesture) return;
          gesture.longPressed = true;
          lpTimer = null;
          openLpMenu(gesture.x, gesture.y);
        }, 420);
      });
      box.addEventListener('pointermove', function (e) {
        var s = screenGesture;
        if (!s || e.pointerId !== s.id || s.longPressed) return;
        if (clickType === 'drag') {
          s.moved = s.moved || Math.hypot(e.clientX - s.x, e.clientY - s.y) >= 8;
          var point = s.moved && screenPoint(e.clientX, e.clientY, true);
          if (point) showScreenDrag(s.start, point);
        } else if (Math.abs(e.clientX - s.x) > 12 || Math.abs(e.clientY - s.y) > 12) {
          resetScreenGesture();
        }
      });
      function cancelPointer(e) {
        if (screenGesture && e.pointerId === screenGesture.id) resetScreenGesture();
      }
      box.addEventListener('pointercancel', cancelPointer);
      box.addEventListener('lostpointercapture', cancelPointer);
      box.addEventListener('pointerleave', function (e) {
        if (clickType !== 'drag') cancelPointer(e);
      });
      box.addEventListener('pointerup', function (e) {
        var s = screenGesture;
        if (!s || e.pointerId !== s.id) return;
        resetScreenGesture();
        if (s.longPressed) return;
        if (clickType === 'drag') {
          if (Math.hypot(e.clientX - s.x, e.clientY - s.y) < 8) return;
          var end = screenPoint(e.clientX, e.clientY, true);
          if (end && (end.relX !== s.start.relX || end.relY !== s.start.relY)) dragOnPc(s.mode, s.start, end);
        } else if (Math.abs(e.clientX - s.x) <= 12 && Math.abs(e.clientY - s.y) <= 12) {
          handleScreenTap(e);
        }
      });
    })();

    function onScreenClick(e) {
      if (!window.PointerEvent && clickType !== 'drag') handleScreenTap(e);
    }

    // 화면 이미지 터치 시 해당 좌표로 PC 마우스 이동 및 실제 클릭 수행
    var lastScreenTap = null;
    function handleScreenTap(e) {
      var point = screenPoint(e.clientX, e.clientY);
      if (!point) return;
      // 손가락 두 번이 몇 픽셀 어긋나면 Windows가 더블클릭으로 보지 않으므로 두 번째는 첫 자리를 쓴다
      if (clickType === 'left' && lastScreenTap && Date.now() - lastScreenTap.at < 400 && Math.hypot(e.clientX - lastScreenTap.x, e.clientY - lastScreenTap.y) < 36) {
        point = lastScreenTap.point;
        lastScreenTap = null;
      } else lastScreenTap = { x: e.clientX, y: e.clientY, at: Date.now(), point: point };
      var relX = point.relX;
      var relY = point.relY;

      var ripple = el('tapRipple');
      ripple.style.left = (relX * 100) + '%';
      ripple.style.top = (relY * 100) + '%';
      ripple.style.display = 'none';
      void ripple.offsetWidth;
      ripple.style.display = 'block';

      if (clickType === 'send') { sendTappedItem(relX, relY); return; }

      if (clickType === 'select') {
        if (!selStart) {
          selStart = { relX: relX, relY: relY };
          var pin = el('selPin');
          if (pin) {
            pin.style.left = (relX * 100) + '%';
            pin.style.top = (relY * 100) + '%';
            pin.style.display = 'block';
          }
          updateScreenHint();
          postAction({ action: 'mouseClick', mode: captureMode, relX: relX, relY: relY, clickType: 'left' },
            '1️⃣ 시작점 지정됨 · 복사할 끝점을 터치하세요');
          return;
        }
        var p1 = selStart;
        hideSelPin();
        receivePcText({ action: 'mouseDrag', mode: captureMode, relX1: p1.relX, relY1: p1.relY, relX2: relX, relY2: relY }, true)
          .finally(function () {
            if (clickType === 'select' && !selStart) setClickType('left');
          });
        return;
      }

      postAction({ action: 'mouseClick', mode: captureMode, relX: relX, relY: relY, clickType: clickType })
        .then(function (data) {
          if (data && data.result && data.result.clicked === false) {
            showToast(data.result.blockedBy
              ? '관리자 권한 창(' + data.result.blockedBy + ')이 클릭을 막고 있어요'
              : 'PC에서 클릭하지 못했어요');
          }
        });
    }

    function launch(name, cmd) { postAction({ action: 'launchAgent', name: name, cmd: cmd }, name.replace(/^[^ ]+ /, '') + ' 실행'); }
    function toggleMaxTerminal() { postAction({ action: 'toggleMaxTerminal' }); }

    var sendingInput = false;
    function syncSend() {
      var input = el('promptInput');
      syncClipboard();
      el('sendBtn').disabled = sendingInput || clipboardBusy || el('attachBtn').disabled || !input.value.trim();
      input.style.height = 'auto';
      input.style.height = Math.min(144, input.scrollHeight) + 'px';
    }

    // 한글 입력 중(조합 중) 엔터는 글자 확정용이라 보내지 않는다
    function onInputKey(e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        submitInput();
      }
    }

    async function submitInput() {
      var input = el('promptInput');
      if (sendingInput || clipboardBusy || !input.value.trim()) return;
      if (el('attachBtn').disabled) { showToast('파일을 다 붙인 뒤 보내 주세요.'); return; }
      var toPc = inputTarget === 'pc';
      var destination = promptDrafts.active;
      var original = input.value;
      sendingInput = true;
      syncSend();
      try {
        var result = await postAction({ action: toPc ? 'typePcWindow' : 'sendPrompt', text: original }, toPc ? 'PC 창에 입력함' : '선택한 터미널로 보냄');
        if (result && result.ok) promptDrafts.sent(destination, original);
      } finally { sendingInput = false; syncSend(); }
    }

    function sendKey(key, toastMsg) { postAction({ action: 'key', key: key }, toastMsg); }
    function pcKey(key) { postAction({ action: 'pcKey', key: key }); }
    function mouseWheel(dir) { postAction({ action: 'mouseWheel', dir: dir }); }
    function winKey(name, toastMsg) { postAction({ action: 'winKey', name: name }, toastMsg); }
    function scrollTerm(direction) { postAction({ action: 'scroll', direction: direction }); }

    function toggleLive() {
      liveOn = !liveOn;
      el('liveIcon').innerHTML = liveOn
        ? '<rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/>'
        : '<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/>';
      el('liveBtn').setAttribute('aria-label', liveOn ? '실시간 보기 일시정지' : '실시간 보기 재개');
      renderStatus();
      if (liveOn) refreshScreen();
    }

    var stateRequest = 0, stateApplied = 0;
    async function loadState() {
      var request = ++stateRequest;
      try {
        var data = await fetchT('/api/state', 10000, function (res) { if (!res.ok) throw connectionError(res); return res.json(); });
        if (request < stateApplied) return;
        stateApplied = request;
        stateReady = true;
        stateProblem = '';
        if (window.AgentWorkspaceUI) AgentWorkspaceUI.acceptState(data);
        if (window.ClipUI) ClipUI.changed(data.clips);
        if (window.setOutboxCount) setOutboxCount(data.outbox);
        checkBuild(data.build);
        hostName = data.host || '';
        el('maxBtn').classList.toggle('on', !!data.isTerminalMaximized);
        var list = el('termList');
        list.innerHTML = '';
        var sessions = window.AgentWorkspaceUI ? (data.sessions || []) : [];
        var taskTerminals = new Set(sessions.filter(function (s) { return s.open; }).map(function (s) { return s.id; }));
        var others = (data.terminals || []).filter(function (t) { return !taskTerminals.has(t.id); });
        el('otherTerminals').hidden = others.length === 0 || !!window.AgentWorkspaceUI;
        others.forEach(function (t) {
          var btn = document.createElement('button');
          btn.className = 'chip' + ((window.AgentWorkspaceUI ? AgentWorkspaceUI.isSelected(t.id) : t.active) ? ' on' : '');
          btn.textContent = t.name;
          btn.onclick = function () { if (window.AgentWorkspaceUI) AgentWorkspaceUI.selectTerminal(t.id); else postAction({ action: 'selectTerminal', index: t.index }); };
          list.appendChild(btn);
        });
      } catch (e) {
        if (request < stateApplied) return;
        stateApplied = request;
        if (e.denied && stateProblem !== '접속 거부') showToast('원격 주소와 두 기기의 Tailscale 계정을 확인하세요.');
        stateProblem = e.denied ? '접속 거부' : '연결 끊김';
      }
      renderStatus();
    }

    // 캡처 도중 클릭하면 지금 받는 화면은 클릭 전 모습이다.
    // 그때 들어온 새로고침은 버리지 않고, 끝나자마자 한 번 더 찍어 클릭 결과를 바로 보여준다.
    function retryScreen() {
      el('placeholder').classList.remove('hidden', 'failed');
      el('placeholderText').textContent = '화면 불러오는 중';
      el('retryScreen').hidden = true;
      refreshScreen();
    }
    function showScreenError(mode) {
      if (mode !== captureMode) return;
      shot.tag = '';
      if (!el('placeholder').classList.contains('failed')) el('viewerWrap').scrollTo(0, 0);
      var panel = el('placeholder');
      panel.classList.add('failed');
      panel.classList.remove('hidden');
      el('placeholderText').textContent = '화면을 가져오지 못했어요';
      el('retryScreen').hidden = false;
    }
    var snapAgain = false, snapControl = null;
    var shot = { mode: '', tag: '', url: '' }; // 지금 보이는 사진. 같으면 PC가 다시 보내지 않는다.
    async function refreshScreen() {
      if (captureMode === 'text') { refreshText(); return; }
      if (busySnap) { snapAgain = true; return; }
      busySnap = true;
      snapAgain = false;
      var mode = captureMode;
      var control = snapControl = new AbortController();
      try {
        var data = await fetchT('/api/screenshot?mode=' + mode + '&tag=' + (shot.mode === mode ? shot.tag : ''), 15000, async function (res) {
          if (res.status === 204) return { same: true };
          if (!res.ok || (res.headers.get('Content-Type') || '').indexOf('image/') !== 0) return {};
          return { blob: await res.blob(), tag: res.headers.get('X-Tag') || '' };
        }, { signal: control.signal });
        if (mode === captureMode && !control.signal.aborted) {
          if (data.same) {
            viewProblem = '';
            el('placeholder').classList.add('hidden');
          } else if (data.blob) {
            var old = shot.url;
            shot = { mode: mode, tag: data.tag, url: URL.createObjectURL(data.blob) };
            var img = el('screenImg');
            try {
              await new Promise(function (resolve, reject) {
                img.onload = resolve;
                img.onerror = reject;
                img.src = shot.url;
              });
              if (mode === captureMode && !control.signal.aborted) {
                viewProblem = '';
                el('placeholder').classList.add('hidden');
              }
            } finally {
              img.onload = img.onerror = null;
              if (old) URL.revokeObjectURL(old);
            }
          } else {
            viewProblem = '화면 오류';
            showScreenError(mode);
          }
        }
      } catch (e) {
        if (mode === captureMode && !control.signal.aborted) {
          viewProblem = '화면 끊김';
          showScreenError(mode);
        }
      }
      snapControl = null;
      busySnap = false;
      renderStatus();
      if (snapAgain && !document.hidden && !window.liveControlOpen) refreshScreen();
    }

    // ---- 채팅 보기: 선택한 작업 터미널의 글자 화면 ----
    // PC가 보낸 줄은 [글자, 글자색, 배경색, 모양] 묶음. 색 번호는 PC 터미널 설정(흰 바탕 팔레트)으로 바꾼다.
    var textState = { id: '', version: -1, busy: false, again: false, auto: false, available: null, hasNew: false, noWrap: false, sideOpen: false };
    var TERM_FG = '#1d1d1f', TERM_BG = '#ffffff';
    var ANSI16 = ['#1d1d1f', '#d70015', '#248a3d', '#b25000', '#0040dd', '#8944ab', '#0071a4', '#6e6e73',
      '#8e8e93', '#ff3b30', '#28a745', '#c93400', '#007aff', '#af52de', '#0090c0', '#aeaeb2'];
    var TERM_FONTS = [10.5, 11.5, 12.5, 14, 15.5, 17];
    var termFontIndex = 2;
    var TEXT_OFF_MSG = '채팅 보기는 PC에서 VS Code를 한 번 완전히 껐다 켜면 켜져요. 그 전에는 모니터 화면으로 볼 수 있어요.';

    function xtermColor(c) {
      if (typeof c === 'string') return c;
      if (c < 16) return ANSI16[c];
      if (c < 232) {
        var n = c - 16, f = function (v) { return v ? v * 40 + 55 : 0; };
        return 'rgb(' + f(Math.floor(n / 36)) + ',' + f(Math.floor(n / 6) % 6) + ',' + f(n % 6) + ')';
      }
      var g = 8 + (c - 232) * 10;
      return 'rgb(' + g + ',' + g + ',' + g + ')';
    }

    // ---- 글자색이 바탕에 묻히지 않게: freebuff·opencode처럼 검은 바탕용 색을 보내는 앱은 흰 채팅 보기에서 안 보인다 ----
    var inkCache = {};
    function rgbOf(c) {
      if (c.charAt(0) !== '#') return c.slice(4, -1).split(',').map(Number);
      return [1, 3, 5].map(function (i) { return parseInt(c.slice(i, i + 2), 16); });
    }
    function lightOf(rgb) { // WCAG 상대 밝기
      var v = rgb.map(function (x) { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
      return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    }
    function contrastOf(a, b) { return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }
    function mixOf(a, b, t) { return a.map(function (x, i) { return Math.round(x + (b[i] - x) * t); }); }
    function readableInk(fg, bg, dim) {
      var key = fg + bg + (dim ? 'd' : '');
      if (inkCache[key]) return inkCache[key];
      var ink = rgbOf(fg), paper = rgbOf(bg), pl = lightOf(paper);
      var toward = pl > 0.18 ? [0, 0, 0] : [255, 255, 255]; // 밝은 바탕이면 진하게, 어두운 바탕이면 밝게
      var now = contrastOf(lightOf(ink), pl), want = 4.5;
      // 반대 바탕용 색이면 거기서 보이던 진하기를 옮겨 본문과 보조 글의 구분을 지킨다. 초록·주황 같은 색은 색감이 남을 만큼만 바꾼다.
      if (now < 3 && Math.max.apply(null, ink) - Math.min.apply(null, ink) < 60) want = Math.max(4.5, Math.min(15, contrastOf(lightOf(ink), lightOf(toward))));
      if (dim) want = Math.max(4.5, want * 0.6);
      if (dim && now >= want) { ink = mixOf(ink, paper, 0.38); now = contrastOf(lightOf(ink), pl); }
      for (var t = 0.05, from = ink; now < want && t <= 1.001; t += 0.05) { ink = mixOf(from, toward, t); now = contrastOf(lightOf(ink), pl); }
      return (inkCache[key] = 'rgb(' + ink.join(',') + ')');
    }

    // opencode처럼 화면 전체를 어둡게 칠하는 앱: 그 바탕은 채팅의 흰 바탕으로, 입력칸 같은 부분 바탕은 옅은 회색으로 바꾼다.
    // 그대로 두면 줄 사이가 끊긴 검은 줄무늬가 된다.
    var appPaper = null, PANEL_BG = '#eceef2';
    var PAINT = /^[\\s─━═│┃║╭╮╰╯┌┐└┘├┤┬┴┼╹╻╸╺▀-▟]+$/; // 글자가 아니라 선과 칸을 그리는 문자
    function isDark(c) { return lightOf(rgbOf(c)) < 0.18; }
    function findPaper(lines) {
      var size = {}, total = 0, top = null;
      lines.forEach(function (runs) { runs.forEach(function (r) {
        var bg = r[2] === null || r[2] === undefined ? '' : xtermColor(r[2]);
        total += r[0].length;
        size[bg] = (size[bg] || 0) + r[0].length;
        if (bg && (!top || size[bg] > size[top])) top = bg;
      }); });
      return top && size[top] > total / 2 && isDark(top) ? top : null;
    }
    function onWhite(c) { return c === appPaper ? null : isDark(c) ? PANEL_BG : c; }

    function textRun(run) {
      if (run.length === 1) return document.createTextNode(run[0]);
      var span = document.createElement('span');
      var flags = run[3] || 0;
      var fg = run[1] === null || run[1] === undefined ? null : xtermColor(run[1]);
      var bg = run[2] === null || run[2] === undefined ? null : xtermColor(run[2]);
      if (flags & 16) { var swap = fg; fg = bg || TERM_BG; bg = swap || TERM_FG; }
      var paint = PAINT.test(run[0]);
      if (appPaper) {
        if (paint && fg && isDark(fg)) fg = onWhite(fg) || TERM_BG; // 칸의 가장자리를 바탕색으로 그린 것
        if (bg) bg = onWhite(bg);
      }
      // 선은 옅은 것이 뜻이므로 그대로 둔다
      if (paint) { if (fg) span.style.color = fg; }
      else if (fg || bg || flags & 2) span.style.color = readableInk(fg || TERM_FG, bg || TERM_BG, flags & 2);
      if (bg) span.style.backgroundColor = bg;
      span.className = (flags & 1 ? 'b ' : '') + (flags & 4 ? 'i ' : '') + (flags & 8 ? 'u' : '');
      span.textContent = run[0];
      return span;
    }

    // ---- 휴대폰 폭으로 다시 읽기 좋게: 앱이 직접 끊은 줄 잇기, 상자 테두리 정리 ----
    function cellsOf(s) {
      var n = 0;
      for (var i = 0; i < s.length; i++) {
        var c = s.codePointAt(i);
        if (c > 0xffff) i++;
        n += (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
          (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60) || (c >= 0x1f300 && c <= 0x1faff) ? 2 : 1;
      }
      return n;
    }
    function runsText(runs) { return runs.map(function (r) { return r[0]; }).join(''); }
    // 글자 위치 a~b만 남긴다 (색 묶음은 그대로)
    function sliceRuns(runs, a, b) {
      var out = [], pos = 0;
      runs.forEach(function (r) {
        var s = Math.max(a, pos), e = Math.min(b, pos + r[0].length);
        if (s < e) { var copy = r.slice(); copy[0] = r[0].slice(s - pos, e - pos); out.push(copy); }
        pos += r[0].length;
      });
      return out;
    }
    // 이 페이지는 템플릿 문자열 안에 있어서 정규식의 역슬래시를 두 번 써야 브라우저에 하나로 간다
    var BOX_ONLY = /^[\\s╭╮╰╯┌┐└┘├┤┬┴┼─━═│┃║▔▁╌╍┄┅]+$/;
    var BOX_SIDES = /^(\\s*[│┃║]\\s?)(.*?)\\s*[│┃║]\\s*$/;
    var LINE_MARK = /^([●•◦▪⎿❯>│┃├└╭╰⏺✶✻✢*+·-]|\\d+[.)]\\s)/;

    // 앱은 자기 칸 폭(w)에 맞춰 줄을 끊어 보낸다. 다음 줄 첫 낱말이 앞줄에 들어갈 자리가 없었으면 끊은 줄로 보고 잇는다.
    // 글머리(●, ⎿, 숫자. 등)로 시작하거나 들여쓰기가 없는 줄은 새 줄로 둔다. 애매하면 잇지 않는다.
    function readableLines(lines, w) {
      var out = [];
      lines.forEach(function (runs) {
        var text = runsText(runs);
        var box = BOX_SIDES.exec(text);
        if (BOX_ONLY.test(text) && text.trim()) { out.push({ runs: runs, rule: true }); return; }
        if (box) { // 상자 안 줄: 양옆 테두리를 떼어 휴대폰에서 테두리만 따로 넘어가지 않게 한다
          runs = sliceRuns(runs, box[1].length, box[1].length + box[2].length);
          text = box[2];
        }
        var prev = out[out.length - 1];
        var indent = text.length - text.replace(/^ +/, '').length;
        var rest = text.slice(indent);
        if (w && prev && !prev.rule && !box && indent > 0 && rest && indent >= prev.indent && !LINE_MARK.test(rest) && /[^ ]$/.test(prev.last)) {
          var used = cellsOf(prev.last);
          var word = rest.split(' ')[0];
          if (used + 1 + cellsOf(word) > w) {
            // 한 줄보다 긴 낱말(경로·주소)만 중간에서 잘린다. 그때는 띄어 쓰지 않고 붙인다.
            var lastWord = prev.last.split(' ').pop();
            var gap = used >= w - 1 && cellsOf(lastWord) + cellsOf(word) > w - indent ? '' : ' ';
            if (gap) prev.runs.push([gap]);
            prev.runs = prev.runs.concat(sliceRuns(runs, indent, text.length));
            prev.last = text;
            return;
          }
        }
        out.push({ runs: runs, last: text, indent: indent });
      });
      return out;
    }

    function textAtBottom() {
      var v = el('viewerWrap');
      return v.scrollHeight - v.scrollTop - v.clientHeight < 40;
    }

    function markTextNew(on) {
      textState.hasNew = on;
      el('textBottomBtn').classList.toggle('has-new', on);
      el('fsLatest').classList.toggle('has-new', on);
    }

    function scrollTextToBottom() {
      followLatest = true;
      var v = el('viewerWrap');
      v.scrollTop = v.scrollHeight;
      markTextNew(false);
    }

    var followLatest = true;
    el('viewerWrap').addEventListener('scroll', function () {
      if (captureMode !== 'text') return;
      followLatest = textAtBottom();
      if (textState.hasNew && followLatest) markTextNew(false);
    }, { passive: true });
    // 빠른 키를 펼치거나 키보드가 올라와 채팅 칸이 줄어도, 최신 글을 보던 중이면 계속 맨 아래를 보여 준다
    if (window.ResizeObserver) {
      new ResizeObserver(function () {
        if (captureMode === 'text' && followLatest && !textState.hasNew) scrollTextToBottom();
      }).observe(el('viewerWrap'));
    }

    function renderTextEmpty(message, action) {
      textState.version = -1;
      var previous = el('termText').querySelector('.term-empty p');
      if (previous && previous.textContent === message && previous.parentElement.dataset.action === (action || '')) return;
      el('textMeta').textContent = '';
      var wrap = document.createElement('div');
      wrap.className = 'term-empty';
      wrap.dataset.action = action || '';
      var p = document.createElement('p');
      p.textContent = message;
      wrap.appendChild(p);
      if (action === 'pick') {
        var pick = document.createElement('button');
        pick.textContent = '작업 고르기';
        pick.onclick = openWorkspaceTab;
        wrap.appendChild(pick);
      } else if (action === 'screen') {
        var screen = document.createElement('button');
        screen.textContent = '모니터 화면으로 보기';
        screen.onclick = function () { showMonitorForTerminal(); };
        wrap.appendChild(screen);
      }
      el('termText').classList.remove('grid');
      el('termText').replaceChildren(wrap);
    }

    // 글자를 길게 눌러 고르는 중에는 화면을 바꾸지 않는다 (선택이 풀리지 않게). 다음 갱신 때 다시 받는다.
    function renderTextLines(data) {
      appPaper = findPaper(data.lines || []);
      var box = el('termText');
      var sel = window.getSelection ? window.getSelection() : null;
      if (sel && !sel.isCollapsed && box.contains(sel.anchorNode)) return false;
      var since = data.since ? new Date(data.since) : null;
      var meta = el('textMeta');
      meta.textContent = (data.sized === false ? '크기 확인 중' : since ? since.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }) + '부터' : '') +
        (data.alt ? ' · 전체 화면' : '');
      meta.title = data.sized === false ? 'PC 터미널 크기를 아직 몰라요. PC에서 터미널 크기를 한 번 바꾸거나 새 출력이 나오면 맞춰져요.' : '이 시각부터 받은 출력이에요. 그 전 내용은 모니터 화면에서 보세요.';
      if (!data.lines.length) {
        renderTextEmpty('아직 받은 출력이 없어요. PC 터미널에 새 글자가 나오면 여기에 보여요. 그 전 내용은 모니터 화면에서 볼 수 있어요.', 'screen');
        return true;
      }
      box.classList.toggle('grid', textState.noWrap);
      var stick = textAtBottom() || box.firstChild === null || box.querySelector('.term-empty');
      var frag = document.createDocumentFragment();
      // 줄바꿈 모드에서 전체 화면 앱이면 휴대폰 폭으로 읽기 좋게 다시 정리한다. ⇆(가로 보기)는 PC 줄 그대로.
      function appendLines(target, lines, w) {
        var items = textState.noWrap ? lines.map(function (runs) { return { runs: runs }; }) : readableLines(lines, w);
        items.forEach(function (item) {
          var div = document.createElement('div');
          div.className = item.rule ? 'tl rule' : 'tl';
          item.runs.forEach(function (run) { div.appendChild(textRun(run)); });
          target.appendChild(div);
        });
      }
      // 옆 창은 접어 두고, 펼친 상태는 0.7초마다 다시 그려도 유지한다
      if (data.side && data.side.length) {
        var side = document.createElement('details');
        side.className = 'term-side';
        side.open = textState.sideOpen;
        side.ontoggle = function () { textState.sideOpen = side.open; };
        var summary = document.createElement('summary');
        summary.textContent = '옆 창 ' + data.side.length + '줄 (대시보드)';
        side.appendChild(summary);
        appendLines(side, data.side);
        frag.appendChild(side);
      }
      appendLines(frag, data.lines, data.w);
      box.replaceChildren(frag);
      if (stick) scrollTextToBottom();
      else markTextNew(true);
      return true;
    }

    async function refreshText() {
      var ui = window.AgentWorkspaceUI;
      // VS Code가 꺼져 대신 뜬 서버(standalone)에는 터미널이 없다
      if (ui && stateReady && !ui.available && textState.auto) { showMonitorForTerminal(); return; }
      if (!ui || !ui.hasTarget) {
        if (textState.control) textState.control.abort();
        textState.id = '';
        viewProblem = '';
        if (!stateReady) { renderTextEmpty('작업 목록을 불러오는 중…'); return; }
        renderTextEmpty('작업실에서 열린 작업을 고르면 그 터미널 내용이 여기에 글자로 나와요.', 'pick');
        return;
      }
      var id = ui.selectedTerminalId;
      if (id !== textState.id) {
        if (textState.control) textState.control.abort();
        textState.id = id;
        viewProblem = '';
        markTextNew(false);
        renderTextEmpty('선택한 작업을 불러오는 중…');
      }
      if (textState.busy) { textState.again = true; return; }
      textState.busy = true;
      textState.again = false;
      var control = textState.control = new AbortController();
      try {
        var data = await fetchT('/api/terminal-text?id=' + encodeURIComponent(id) + '&since=' + textState.version, 10000, function (res) {
          if (!res.ok) throw connectionError(res);
          return res.json();
        }, { signal: control.signal });
        if (!control.signal.aborted && captureMode === 'text' && id === textState.id && id === ui.selectedTerminalId && ui.hasTarget) {
          viewProblem = '';
          if (!data) {
            if (textState.auto) showMonitorForTerminal();
            else renderTextEmpty('VS Code 연결을 기다리고 있어요. 그동안 모니터 화면으로 볼 수 있어요.', 'screen');
          } else if (data.available === false) {
            textState.available = false;
            if (textState.auto) {
              showMonitorForTerminal();
              showToast('채팅 보기는 PC에서 VS Code를 다시 켜면 쓸 수 있어요');
            } else {
              renderTextEmpty(TEXT_OFF_MSG, 'screen');
            }
          } else if (!data.ok) {
            viewProblem = '채팅 오류';
            renderTextEmpty(data.error || '터미널 내용을 가져오지 못했어요.', 'pick');
          } else {
            textState.available = true;
            if (!data.unchanged && renderTextLines(data)) textState.version = data.version;
          }
        }
      } catch (e) {
        if (!control.signal.aborted && captureMode === 'text' && id === textState.id && id === ui.selectedTerminalId) {
          viewProblem = e.denied ? '접속 거부' : '채팅 끊김';
          if (textState.version === -1) renderTextEmpty('채팅 응답이 없어요. 연결되면 다시 불러옵니다.');
        }
      }
      textState.control = null;
      textState.busy = false;
      renderStatus();
      if (textState.again && captureMode === 'text' && !document.hidden && !window.liveControlOpen) refreshText();
    }

    function applyTermFont() {
      el('viewerWrap').style.setProperty('--term-font', TERM_FONTS[termFontIndex] + 'px');
    }

    function changeTermFont(step) {
      termFontIndex = clamp(termFontIndex + step, 0, TERM_FONTS.length - 1);
      applyTermFont();
      try { localStorage.setItem('remote.termFont', String(termFontIndex)); } catch (e) {}
      if (textState.hasNew === false) scrollTextToBottom();
    }

    (function restoreTermFont() {
      try {
        var saved = Number(localStorage.getItem('remote.termFont'));
        if (localStorage.getItem('remote.termFont') !== null && saved >= 0 && saved < TERM_FONTS.length) termFontIndex = saved;
        textState.noWrap = localStorage.getItem('remote.termNoWrap') === '1';
      } catch (e) {}
      applyTermFont();
      el('textWrapBtn').setAttribute('aria-pressed', String(textState.noWrap));
    })();

    // ⇆: 줄바꿈 없이 PC 화면 줄 그대로 가로로 밀어 보기 (표·상자 화면용). 기본은 휴대폰 폭에 맞춰 줄바꿈.
    function toggleTextWrap() {
      textState.noWrap = !textState.noWrap;
      el('termText').classList.toggle('grid', textState.noWrap);
      el('textWrapBtn').setAttribute('aria-pressed', String(textState.noWrap));
      try { localStorage.setItem('remote.termNoWrap', textState.noWrap ? '1' : '0'); } catch (e) {}
      if (!textState.hasNew) scrollTextToBottom();
    }

    // 작업을 고르면 채팅 보기로 연다. 아직 채팅 보기를 쓸 수 없는 PC면 모니터 화면으로 연다.
    function showSelectedTerminal() {
      // Herdr 터미널은 VS Code 채팅 보기 설정과 상관없이 글자로 읽을 수 있다
      var inHerdr = window.AgentWorkspaceUI && AgentWorkspaceUI.selectedTerminalId.indexOf('herdr:') === 0;
      if (textState.available === false && !inHerdr) showMonitorForTerminal(); else setScreenMode('text', true);
    }

    // ---- 작업 알림 (웹 푸시) ----
    // 아이폰은 '홈 화면에 추가'한 웹 앱에서만 푸시를 받을 수 있다 (iOS 16.4+)
    var swReg = null;
    var pushKey = null;

    var SHEETS = {
      loading: '<h2 id="sheetTitle">작업 알림</h2><p>확인 중…</p><button class="big-btn plain" onclick="closeNotifySheet()">닫기</button>',
      install: '<h2 id="sheetTitle">홈 화면에 추가하면 알림을 받아요</h2>' +
        '<p>아이폰은 홈 화면에 추가한 웹 앱에만 알림을 보낼 수 있어요.</p>' +
        '<ol class="steps"><li>사파리 아래쪽 공유 버튼을 누르세요</li><li>‘홈 화면에 추가’를 누르세요</li><li>홈 화면의 ‘원격 제어’로 열고 🔔을 다시 누르세요</li></ol>' +
        '<button class="big-btn plain" onclick="closeNotifySheet()">확인</button>',
      unsupported: '<h2 id="sheetTitle">알림을 지원하지 않아요</h2><p>iOS 16.4 이상에서 알림을 받을 수 있어요. 설정 › 일반 › 소프트웨어 업데이트를 확인해 주세요.</p>' +
        '<button class="big-btn plain" onclick="closeNotifySheet()">확인</button>',
      server: '<h2 id="sheetTitle">PC 쪽 알림이 준비되지 않았어요</h2><p>PC의 VS Code를 다시 불러온 뒤 시도해 주세요.</p>' +
        '<button class="big-btn plain" onclick="closeNotifySheet()">확인</button>',
      denied: '<h2 id="sheetTitle">알림이 꺼져 있어요</h2><p>설정 › 알림 › 원격 제어에서 ‘알림 허용’을 켜 주세요.</p>' +
        '<button class="big-btn plain" onclick="closeNotifySheet()">확인</button>',
      off: '<h2 id="sheetTitle">작업 알림 받기</h2><p>클로드·코덱스가 작업을 끝내거나, 클로드가 승인을 기다릴 때 이 아이폰으로 알려 드려요.</p>' +
        '<button class="big-btn" onclick="enablePush()">알림 켜기</button>' +
        '<button class="big-btn plain" onclick="closeNotifySheet()">나중에</button>',
      on: '<h2 id="sheetTitle">알림 켜짐</h2><p>클로드·코덱스 작업이 끝나거나 승인이 필요하면 이 아이폰으로 알려 드려요.</p>' +
        '<button class="big-btn" onclick="testPush()">테스트 알림 보내기</button>' +
        '<button class="big-btn destructive" onclick="disablePush()">알림 끄기</button>' +
        '<button class="big-btn plain" onclick="closeNotifySheet()">닫기</button>'
    };

    function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
    function isStandalone() { return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; }

    function b64ToBytes(b64) {
      var pad = '='.repeat((4 - b64.length % 4) % 4);
      var raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
      var out = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      return out;
    }

    async function getPushState() {
      if (!pushSupported()) return isStandalone() ? 'unsupported' : 'install';
      try {
        var k = await (await fetch('/api/push/key')).json();
        if (!k.enabled || !k.publicKey) return 'server';
        pushKey = k.publicKey;
      } catch (e) { return 'server'; }
      if (Notification.permission === 'denied') return 'denied';
      if (!swReg) return 'off';
      var sub = await swReg.pushManager.getSubscription();
      return sub && Notification.permission === 'granted' ? 'on' : 'off';
    }

    function setBell(on) { el('bellBtn').classList.toggle('on', on); }
    // 알림 요청이 늦게 끝나도 새 전원·삭제 확인창을 덮어쓰지 않는다.
    var sheetVersion = 0, sheetOrigin = null;
    function setBackgroundInert(selector, inert) {
      document.querySelectorAll(selector).forEach(function (node) { node.inert = inert; });
    }
    function showRemoteSheet(focus) {
      if (!document.body.classList.contains('sheet-open')) sheetOrigin = document.activeElement;
      document.body.classList.add('sheet-open');
      setBackgroundInert('.nav, .remote-layout, .dock', true);
      (focus || el('notifySheet')).focus({ preventScroll: true });
      return ++sheetVersion;
    }
    function renderSheet(state, version) {
      if (version !== sheetVersion) return;
      el('sheetBody').innerHTML = SHEETS[state] || SHEETS.server;
      el('notifySheet').focus({ preventScroll: true });
    }
    async function openNotifySheet() {
      el('sheetBody').innerHTML = SHEETS.loading;
      var version = showRemoteSheet();
      var s = await getPushState().catch(function () { return 'server'; });
      if (version !== sheetVersion) return;
      setBell(s === 'on');
      renderSheet(s, version);
    }
    function closeNotifySheet() {
      ++sheetVersion;
      document.body.classList.remove('sheet-open');
      setBackgroundInert('.nav, .remote-layout, .dock', false);
      if (sheetOrigin && sheetOrigin.isConnected) sheetOrigin.focus({ preventScroll: true });
      sheetOrigin = null;
    }
    el('notifySheet').addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { event.preventDefault(); closeNotifySheet(); return; }
      if (event.key !== 'Tab') return;
      var buttons = this.querySelectorAll('button:not(:disabled)');
      var first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && (event.target === first || event.target === this)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && event.target === last) { event.preventDefault(); first.focus(); }
    });

    // ---- PC 창 닫기 · 전원 (되돌릴 수 없어 확인 시트를 한 번 거친다) ----
    var CONFIRMS = {
      closeAll: {
        title: '모든 창을 닫을까요?',
        body: '작업 표시줄에 떠 있는 창을 모두 닫아요. X 버튼을 누른 것과 같아서, 저장하지 않은 문서는 저장할지 묻는 창이 남아요. 원격이 끊기지 않도록 VS Code와 Herdr는 닫지 않아요.',
        ok: '모든 창 닫기', cls: ''
      },
      restart: {
        title: 'PC를 강제로 다시 시작할까요?',
        body: '저장하지 않은 내용은 묻지 않고 사라져요. 다시 켜지면 1~2분 뒤 원격에 다시 접속할 수 있어요.',
        ok: '강제 다시 시작', cls: ' danger'
      },
      powerOff: {
        title: 'PC를 강제로 끌까요?',
        body: '저장하지 않은 내용은 묻지 않고 사라져요. 꺼진 뒤에는 원격으로 다시 켤 수 없어요. 스마트 플러그로 전원을 껐다 켜야 해요.',
        ok: '강제 종료', cls: ' danger'
      }
    };

    function openConfirmSheet(kind) {
      var c = CONFIRMS[kind];
      el('sheetBody').innerHTML =
        '<h2 id="sheetTitle">' + c.title + '</h2><p>' + c.body + '</p>' +
        '<button class="big-btn' + c.cls + '" onclick="runPcCommand(\\'' + kind + '\\')">' + c.ok + '</button>' +
        '<button class="big-btn plain" onclick="closeNotifySheet()">취소</button>';
      showRemoteSheet(el('sheetBody').lastElementChild);
    }

    async function runPcCommand(kind) {
      closeNotifySheet();
      if (kind === 'closeAll') {
        var r = await postAction({ action: 'closeAllWindows' });
        var n = r && r.result ? r.result.closed : null;
        showToast(n === null ? '보내지 못했어요' : n === 0 ? '닫을 창이 없어요' : '창 ' + n + '개를 닫았어요');
        return;
      }
      var r2 = await postAction({ action: kind === 'restart' ? 'powerRestart' : 'powerOff' });
      if (r2 && r2.ok) showToast(kind === 'restart' ? '다시 시작하는 중…' : 'PC를 끄는 중…');
    }

    // AhnLab 경고창은 관리자 권한이라 화면 클릭이 막힌다. PC에 등록한 관리자 작업으로 '아니오'를 누른다
    var PRESS_NO_MSG = {
      done: "'아니오'를 눌렀어요",
      none: '열린 보안 경고창이 없어요',
      setup: 'PC에서 보안창 처리 도우미를 확인해 주세요',
      blocked: '창이 닫히지 않았어요'
    };
    async function pressNo() {
      showToast('누르는 중…');
      var r = await postAction({ action: 'pressNo' });
      var s = r && r.result ? r.result.status : null;
      showToast(PRESS_NO_MSG[s] || '보내지 못했어요');
    }

    function unlockMessage(result) {
      var state = result && (result.state || (result.unlocked ? '0' : ''));
      return state === '0' ? 'PC에서 입력할 창을 다시 선택했어요'
        : state === 'closed' ? '은행 보안 프로그램을 종료하고 풀었어요'
        : state === 'blocked' ? 'PC의 관리자 도우미가 응답하지 않아요. PC를 다시 켜도 같으면 도우미를 다시 설치해 주세요'
        : state === 'admin' ? '관리자 도우미로만 입력돼요. 누르기와 직접 조작은 쓸 수 있어요'
        : state === 'refused' ? '은행 보안 프로그램이 종료되지 않았어요'
        : state === 'other' ? '다른 프로그램이 막고 있어요'
        : '보내지 못했어요';
    }

    async function unlockClick() {
      showToast('클릭 잠금 해제 중…');
      var r = await postAction({ action: 'unlockClick' });
      var message = unlockMessage(r && r.result);
      showToast(message);
      return message;
    }

    async function enablePush() {
      var version = sheetVersion;
      // 권한 요청은 버튼을 누른 직후 바로 해야 iOS가 허용 창을 띄운다
      var perm = await Notification.requestPermission();
      if (perm !== 'granted') { renderSheet(perm === 'denied' ? 'denied' : 'off', version); return; }
      try {
        if (!swReg) swReg = await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;
        var sub = await swReg.pushManager.getSubscription();
        if (!sub) sub = await swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(pushKey) });
        var r = await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: sub.toJSON() })
        });
        if (!r.ok) throw new Error('subscribe');
        setBell(true);
        renderSheet('on', version);
        showToast('알림을 켰어요');
      } catch (e) {
        showToast('알림을 켜지 못했어요');
      }
    }

    async function disablePush() {
      var version = sheetVersion;
      try {
        var sub = swReg && await swReg.pushManager.getSubscription();
        if (sub) {
          await fetch('/api/push/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: sub.endpoint })
          });
          await sub.unsubscribe();
        }
      } catch (e) {}
      setBell(false);
      renderSheet('off', version);
      showToast('알림을 껐어요');
    }

    async function testPush() {
      try {
        var r = await (await fetch('/api/push/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
        showToast(r.sent ? '보냈어요 · 곧 도착해요' : '받을 기기가 없어요');
      } catch (e) {
        showToast('보내지 못했어요');
      }
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js')
        .then(function (r) { swReg = r; return getPushState(); })
        .then(function (s) { setBell(s === 'on'); })
        .catch(function () {});
    }

    placeToolMenu();
    setClickType('left');
    setZoom(175);
    renderCustomCmds();
    syncSend();
    setScreenMode('text', true);
    document.addEventListener('DOMContentLoaded', async function () {
      await loadState();
      if (captureMode === 'text' && !document.hidden && !window.liveControlOpen) refreshText();
    });
    // 사파리가 백그라운드일 때는 캡처를 멈춰 PC와 배터리 부담을 줄인다
    setInterval(function () {
      if (liveOn && !stateProblem && !viewProblem && !document.hidden && !window.liveControlOpen) refreshScreen();
    }, 700);
    setInterval(function () {
      if (document.hidden || stateRequest > stateApplied) return;
      if ((stateProblem || viewProblem) && liveOn) retryConnection();
      else loadState();
    }, 3000);
    window.addEventListener('online', function () { if (!document.hidden) retryConnection(); });
    window.addEventListener('offline', function () {
      stateApplied = ++stateRequest;
      stateProblem = '연결 끊김';
      renderStatus();
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) retryConnection();
    });
  </script>
  <script src="/workspace-ui.js"></script>
  <script src="/clip-ui.js"></script>
  <script src="/voice-ui.js"></script>
  <script src="/transfer-ui.js"></script>
  <script src="/live-ui.js"></script>
</body>
</html>`;
}


module.exports = { getIphoneWebAppHtml };
