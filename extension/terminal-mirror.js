'use strict';

// 휴대폰 '채팅' 보기: VS Code 터미널에 쓰이는 출력을 화면 없는 xterm에 그대로 흘려 넣어
// 커서 이동·지우기까지 반영된 화면을 복원하고, 그 글자와 색을 휴대폰으로 넘긴다.
// 출력 이벤트(onDidWriteTerminalData)는 제안 API라 argv.json의 enable-proposed-api로 켜야 한다.
let HeadlessTerminal = null;
try { ({ Terminal: HeadlessTerminal } = require('@xterm/headless')); } catch (e) {}
// VS Code 터미널은 Unicode 11 글자폭(이모지 2칸)을 쓴다. 거울도 같게 세야 칸 위치가 맞는다. 없으면 기본(v6)으로 둔다.
let Unicode11Addon = null;
try { ({ Unicode11Addon } = require('@xterm/addon-unicode11')); } catch (e) {}

const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 40;
const SCROLLBACK = 3000;
const MAX_LINES = 800;
const FLAG_BOLD = 1, FLAG_DIM = 2, FLAG_ITALIC = 4, FLAG_UNDERLINE = 8, FLAG_INVERSE = 16;

function colorOf(cell, fg) {
  if (fg ? cell.isFgDefault() : cell.isBgDefault()) return null;
  const value = fg ? cell.getFgColor() : cell.getBgColor();
  if (fg ? cell.isFgRGB() : cell.isBgRGB()) return '#' + value.toString(16).padStart(6, '0');
  return value; // 0~255 팔레트 번호
}

function flagsOf(cell) {
  return (cell.isBold() ? FLAG_BOLD : 0) | (cell.isDim() ? FLAG_DIM : 0) | (cell.isItalic() ? FLAG_ITALIC : 0) |
    (cell.isUnderline() ? FLAG_UNDERLINE : 0) | (cell.isInverse() ? FLAG_INVERSE : 0);
}

// 한 줄을 [글자, 글자색, 배경색, 모양] 묶음으로 압축한다.
// 끝의 빈칸(배경 없음)은 버리되, 다음 줄로 이어지는 줄이면 단어 사이 공백이라 남긴다.
// start~end: 옆 창을 나눌 때 그 칸 범위만 읽는다.
function lineRuns(line, cols, cell, trim = true, start = 0, end = cols) {
  const runs = [];
  let text = '', fg = null, bg = null, flags = 0;
  const flush = () => {
    if (!text) return;
    const run = [text];
    if (fg !== null || bg !== null || flags) run.push(fg);
    if (bg !== null || flags) run.push(bg);
    if (flags) run.push(flags);
    runs.push(run);
    text = '';
  };
  for (let x = start; x < end; x++) {
    if (!line.getCell(x, cell) || cell.getWidth() === 0) continue; // 넓은 글자의 뒷칸
    const nextFg = colorOf(cell, true), nextBg = colorOf(cell, false), nextFlags = flagsOf(cell);
    if (nextFg !== fg || nextBg !== bg || nextFlags !== flags) { flush(); fg = nextFg; bg = nextBg; flags = nextFlags; }
    text += cell.getChars() || ' ';
  }
  flush();
  while (trim && runs.length) {
    const last = runs[runs.length - 1];
    if (last[2] !== undefined && last[2] !== null) break;
    if (last[3] & FLAG_INVERSE) break;
    last[0] = last[0].replace(/ +$/, '');
    if (last[0]) break;
    runs.pop();
  }
  return runs;
}

// 화면에 차지하는 칸 수 (한글·한자·이모지 2칸, 나머지 1칸). 크기 추정용이라 대략이면 된다.
function textCells(text) {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (c < 0x20 || (c >= 0x300 && c < 0x370) || c === 0x200d || (c >= 0xfe00 && c <= 0xfe0f)) continue;
    n += (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6) || (c >= 0x1f300 && c <= 0x1faff) || (c >= 0x20000 && c <= 0x3fffd) ? 2 : 1;
  }
  return n;
}

// 앱이 커서를 보내는 절대 위치(열 G, 행·열 H)와 그 뒤에 쓰는 글자로, 실제 터미널이 적어도 몇 칸·몇 줄인지 알아낸다.
// VS Code가 알려 주는 크기는 확장이 다시 켜진 뒤 비어 있거나 실제와 다를 때가 있어서(80칸이라는데 113칸에 씀) 출력으로 확인한다.
const POSITION_RE = /\x1b\[(?:(\d+);)?(\d*)([GHf`])((?:[^\x1b\r\n]|\x1b\[[\d;]*m)*)/g;
const SGR_RE = /\x1b\[[\d;]*m/g;
function neededSize(data) {
  let cols = 0, rows = 0;
  if (data.indexOf('\x1b[') === -1) return { cols, rows };
  POSITION_RE.lastIndex = 0;
  let m;
  while ((m = POSITION_RE.exec(data))) {
    let row = 0, col;
    if (m[3] === 'G' || m[3] === '`') col = Number(m[2] || 1);
    else if (m[1] !== undefined) { row = Number(m[1] || 1); col = Number(m[2] || 1); }
    else { row = Number(m[2] || 1); col = 1; }
    cols = Math.max(cols, col - 1 + textCells(m[4].replace(SGR_RE, '')));
    rows = Math.max(rows, row);
  }
  return { cols, rows };
}

const DIVIDERS = new Set(['│', '┃', '║', '▕', '▏']);

// 전체 화면 앱이 세로줄(│)로 나눈 옆 창(대시보드 등)이 있으면 그 칸을 찾는다. 없으면 -1.
// 글이 있는 줄의 절반 이상에서 같은 칸에 세로줄이 있어야 나눈 것으로 본다 (글 속 상자 테두리는 그만큼 길지 않다).
function findDivider(buf, first, last, cols, cell) {
  const counts = new Array(cols).fill(0);
  let rows = 0;
  for (let y = first; y <= last; y++) {
    const line = buf.getLine(y);
    if (!line || !line.translateToString(true).trim()) continue;
    rows++;
    for (let x = Math.floor(cols * 0.2); x < cols - 4; x++) {
      if (line.getCell(x, cell) && DIVIDERS.has(cell.getChars())) counts[x]++;
    }
  }
  let best = -1;
  for (let x = 0; x < cols; x++) if (counts[x] > (best < 0 ? 0 : counts[best])) best = x;
  return best >= 0 && counts[best] >= Math.max(4, rows * 0.5) ? best : -1;
}

class TerminalMirror {
  constructor(vscode, log) {
    this.vscode = vscode;
    this.log = log || (() => {});
    this.mirrors = new Map();
    this.available = false;
    this.reason = HeadlessTerminal ? 'notStarted' : 'module';
  }

  start(subscriptions) {
    if (!HeadlessTerminal) return false;
    const win = this.vscode.window;
    // 허용되지 않은 제안 API는 이벤트에 구독하는 순간 예외가 난다 (읽기만 해서는 알 수 없음)
    try {
      if (typeof win.onDidWriteTerminalData !== 'function') throw new Error('no proposal');
      subscriptions.push(win.onDidWriteTerminalData(e => this.write(e.terminal, e.data)));
    } catch (e) {
      this.reason = 'proposal';
      this.log(`terminal mirror proposal error: ${e && e.message}`);
      return false;
    }
    try {
      if (typeof win.onDidChangeTerminalDimensions === 'function') subscriptions.push(win.onDidChangeTerminalDimensions(e => this.resize(e.terminal, e.dimensions)));
    } catch (e) {}
    subscriptions.push(win.onDidCloseTerminal(t => this.drop(t)));
    subscriptions.push({ dispose: () => { for (const t of [...this.mirrors.keys()]) this.drop(t); } });
    this.available = true;
    this.reason = '';
    return true;
  }

  ensure(terminal) {
    let m = this.mirrors.get(terminal);
    if (m) return m;
    let dims;
    try { dims = terminal.dimensions; } catch (e) {}
    const term = new HeadlessTerminal({
      cols: dims?.columns || DEFAULT_COLS, rows: dims?.rows || DEFAULT_ROWS,
      scrollback: SCROLLBACK, allowProposedApi: true
    });
    if (Unicode11Addon) {
      try { term.loadAddon(new Unicode11Addon()); term.unicode.activeVersion = '11'; } catch (e) { this.log(`mirror unicode11: ${e.message}`); }
    }
    // 판 번호는 시각에서 시작한다. 0부터 세면 서버를 다시 켰을 때 휴대폰이 들고 있던 옛 번호와 겹쳐 바뀐 화면을 안 받을 수 있다.
    m = { term, version: Date.now(), since: terminal.since || new Date().toISOString(), reported: null, seen: { cols: 0, rows: 0 } };
    this.mirrors.set(terminal, m);
    return m;
  }

  // 폭이 PC 터미널보다 좁으면 커서로 그리는 화면(Claude·Codex)이 옆줄로 넘쳐 뒤섞인다.
  // 크기는 VS Code가 알려 준 값과 출력에서 확인한 값 중 큰 쪽을 쓴다. 넓은 쪽으로 틀리면 끝에 빈칸만 남는다.
  syncSize(terminal, m) {
    let dims;
    try { dims = terminal.dimensions; } catch (e) {}
    if (dims && dims.columns > 0 && dims.rows > 0) m.reported = dims;
    const cols = Math.max(m.reported?.columns || 0, m.seen.cols);
    const rows = Math.max(m.reported?.rows || 0, m.seen.rows);
    if (!cols) return;
    const next = { cols, rows: rows || m.term.rows };
    if (m.term.cols === next.cols && m.term.rows === next.rows) return;
    try { m.term.resize(next.cols, next.rows); m.version++; } catch (e) { this.log(`mirror resize: ${e.message}`); }
  }

  write(terminal, data) {
    if (!terminal || typeof data !== 'string') return;
    const m = this.ensure(terminal);
    // 전체 화면을 새로 열고 닫을 때는 앱이 지금 크기로 다시 그리므로, 출력에서 확인한 크기를 새로 잰다
    if (/\x1b\[\?(1049|1047|47)[hl]/.test(data)) m.seen = { cols: 0, rows: 0 };
    const need = neededSize(data);
    if (need.cols > m.seen.cols) m.seen.cols = need.cols;
    if (need.rows > m.seen.rows) m.seen.rows = need.rows;
    this.syncSize(terminal, m);
    m.term.write(data, () => { m.version++; });
  }

  // 실제로 창 크기가 바뀐 것이므로 예전에 확인한 크기는 버린다
  resize(terminal, dims) {
    const m = this.mirrors.get(terminal);
    if (!m || !dims || !(dims.columns > 0) || !(dims.rows > 0)) return;
    m.reported = dims;
    m.seen = { cols: 0, rows: 0 };
    this.syncSize(terminal, m);
  }

  drop(terminal) {
    const m = this.mirrors.get(terminal);
    if (!m) return;
    this.mirrors.delete(terminal);
    try { m.term.dispose(); } catch (e) {}
  }

  // since가 지금 판과 같으면 내용 없이 돌려줘서 0.7초마다 묻는 휴대폰의 데이터 사용을 줄인다.
  // 줄바꿈이 터미널 폭 때문에 생긴 줄(isWrapped)은 앞줄에 이어 붙여, 휴대폰 폭으로 다시 줄바꿈되게 한다.
  // 전체 화면 앱(alt 화면)은 칸 위치로 그린 판이라 이어 붙이지 않고 줄 그대로 보낸다.
  // 세로줄로 나뉜 옆 창이 있으면 넓은 쪽(대화)은 lines, 좁은 쪽은 side로 따로 보내 휴대폰 폭에서 대화가 섞이지 않게 한다.
  snapshot(terminal, since) {
    if (!this.available) return { available: false, reason: this.reason };
    const m = this.mirrors.get(terminal);
    if (!m) return { available: true, version: 0, lines: [], empty: true };
    this.syncSize(terminal, m);
    if (Number(since) === m.version) return { available: true, version: m.version, unchanged: true };
    const buf = m.term.buffer.active;
    const alt = buf.type === 'alternate';
    const cols = m.term.cols;
    const cell = buf.getNullCell();
    let last = buf.length - 1;
    while (last >= 0 && !buf.getLine(last)?.translateToString(true).trim()) last--;
    let first = Math.max(0, last + 1 - MAX_LINES);
    while (!alt && first > 0 && buf.getLine(first)?.isWrapped) first--;
    const divider = alt ? findDivider(buf, first, last, cols, cell) : -1;
    const mainLeft = divider < 0 || divider >= cols / 2;
    const main = divider < 0 ? [0, cols] : mainLeft ? [0, divider] : [divider + 1, cols];
    const lines = [], side = [];
    for (let y = first; y <= last; y++) {
      const line = buf.getLine(y);
      if (!line) continue;
      const joinNext = !alt && buf.getLine(y + 1)?.isWrapped;
      const runs = lineRuns(line, cols, cell, !joinNext, main[0], main[1]);
      if (!alt && line.isWrapped && lines.length) lines[lines.length - 1].push(...runs);
      else lines.push(runs);
      if (divider >= 0) {
        const sideRuns = mainLeft ? lineRuns(line, cols, cell, true, divider + 1, cols) : lineRuns(line, cols, cell, true, 0, divider);
        if (sideRuns.some(r => r[0].trim())) side.push(sideRuns);
      }
    }
    while (lines.length && !lines[lines.length - 1].some(r => r[0].trim())) lines.pop();
    while (alt && lines.length && !lines[0].some(r => r[0].trim())) lines.shift(); // 전체 화면 위쪽 빈 줄
    const sized = !!(m.reported || m.seen.cols);
    // w: 전체 화면 앱의 대화 칸 폭. 휴대폰은 이 폭에서 앱이 직접 끊은 줄을 다시 이어 붙인다.
    const w = alt ? main[1] - main[0] : undefined;
    return { available: true, version: m.version, cols, sized, alt, w, since: m.since, lines, ...(divider >= 0 ? { side } : {}) };
  }
}

module.exports = { TerminalMirror, lineRuns, neededSize, textCells };
