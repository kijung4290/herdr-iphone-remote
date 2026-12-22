'use strict';

// 'PC에서 보냄' 목록. 탐색기 우클릭 메뉴(send-to-devices.vbs)와 VS Code 메뉴가 쪽지 파일(<id>.txt, 내용은 경로 하나)을
// 남기고 서버는 읽기만 한다. 작업 폴더 밖의 파일도 담을 수 있어서, 담는 기능은 일부러 HTTP로 열지 않는다.
// 예외는 다른 기기가 올려서 받은 기록이 있는 항목뿐이다(file-transfer.js의 share).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { pathToFileURL } = require('url');
const { randomUUID } = require('crypto');
const { execFile } = require('child_process');

const KEEP_MS = 24 * 60 * 60 * 1000;
const ID_RE = /^[\w-]{1,80}$/;

function decode(buf) {
  const text = buf[0] === 0xff && buf[1] === 0xfe ? buf.subarray(2).toString('utf16le') : buf.toString('utf8').replace(/^\ufeff/, '');
  return text.trim();
}

class Outbox {
  constructor(dir, keepMs = KEEP_MS) { this.dir = dir; this.keepMs = keepMs; }

  file(id) { return path.join(this.dir, id + '.txt'); }

  async ids() {
    try { return (await fsp.readdir(this.dir)).filter(n => n.endsWith('.txt')).map(n => n.slice(0, -4)).filter(id => ID_RE.test(id)); } catch (_) { return []; }
  }

  // 최근에 담은 순서. 하루 지난 쪽지와 같은 파일을 다시 담은 옛 쪽지는 지운다 (원본 파일은 건드리지 않는다).
  async list() {
    const notes = [];
    for (const id of await this.ids()) {
      try {
        const st = await fsp.stat(this.file(id));
        const target = decode(await fsp.readFile(this.file(id)));
        if (Date.now() - st.mtimeMs > this.keepMs || !path.isAbsolute(target)) { await this.remove([id]); continue; }
        notes.push({ id, target, added: st.mtimeMs });
      } catch (_) {}
    }
    notes.sort((a, b) => b.added - a.added);
    const seen = new Set();
    const result = [];
    for (const note of notes) {
      const key = note.target.toLowerCase();
      if (seen.has(key)) { await this.remove([note.id]); continue; }
      seen.add(key);
      result.push(note);
    }
    return result;
  }

  async target(id) {
    if (!ID_RE.test(String(id))) return null;
    try { return decode(await fsp.readFile(this.file(id))); } catch (_) { return null; }
  }

  async add(targets) {
    await fsp.mkdir(this.dir, { recursive: true });
    const ids = [];
    for (const target of targets) {
      const id = 'v' + randomUUID();
      const tmp = path.join(this.dir, id + '.tmp');
      await fsp.writeFile(tmp, target, 'utf8');
      await fsp.rename(tmp, this.file(id)); // 다 쓴 쪽지만 보이게 한다
      ids.push(id);
    }
    return ids;
  }

  async remove(ids) {
    for (const id of ids) if (ID_RE.test(String(id))) await fsp.unlink(this.file(id)).catch(() => {});
  }

  // 여러 파일을 고르면 쪽지가 하나씩 생기므로 잠시 모았다가 한 번만 알린다
  watch(onAdded, wait = 1500) {
    let timer = null, watcher = null, closed = false, known = null;
    const start = this.ids().then(ids => { known = new Set(ids); });
    const check = async () => {
      await start;
      const now = await this.ids();
      const added = now.filter(id => !known.has(id));
      known = new Set(now);
      if (added.length && !closed) onAdded(added.length);
    };
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      watcher = fs.watch(this.dir, () => { clearTimeout(timer); timer = setTimeout(() => check().catch(() => {}), wait); });
      watcher.on('error', () => {});
    } catch (_) {}
    return { ready: start, close() { closed = true; clearTimeout(timer); if (watcher) watcher.close(); } };
  }
}

// 우클릭한 사람이 담긴 것을 바로 알 수 있게 Windows 알림을 띄운다 (글은 환경 변수로 넘겨 명령으로 해석되지 않게 한다)
// folder를 주면 알림을 눌렀을 때 그 폴더가 열린다
function showToast(title, body, folder) {
  const script = `[void][Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]
$x=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$t=$x.GetElementsByTagName('text'); [void]$t.Item(0).AppendChild($x.CreateTextNode($env:TOAST_TITLE)); [void]$t.Item(1).AppendChild($x.CreateTextNode($env:TOAST_BODY))
if($env:TOAST_LINK){$x.DocumentElement.SetAttribute('activationType','protocol'); $x.DocumentElement.SetAttribute('launch',$env:TOAST_LINK)}
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show([Windows.UI.Notifications.ToastNotification]::new($x))`;
  return new Promise(resolve => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
    { windowsHide: true, timeout: 15000, env: { ...process.env, TOAST_TITLE: title, TOAST_BODY: body, TOAST_LINK: folder ? pathToFileURL(folder).href : '' } }, err => resolve(!err)));
}

module.exports = { Outbox, showToast };
