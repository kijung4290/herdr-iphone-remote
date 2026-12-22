'use strict';

// 다른 기기에서 보낸 파일을 이 PC의 어디에 저장할지 정한다. 기본은 바탕화면.
// 원격 화면에서는 아래 목록에 있는 폴더만 고를 수 있다. 임의의 경로는 PC에 뜨는 폴더 선택 창으로만 정한다(시작프로그램 폴더 등에 쓰는 것을 막기 위해).
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { TransferError } = require('./transfer-error');

// 바탕화면이 OneDrive 등으로 옮겨져 있을 수 있어 Windows에 실제 위치를 묻는다
function askKnownFolders() {
  const home = os.homedir();
  const fallback = { desktop: path.join(home, 'Desktop'), downloads: path.join(home, 'Downloads'), documents: path.join(home, 'Documents') };
  const script = "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); @{desktop=[Environment]::GetFolderPath('Desktop');documents=[Environment]::GetFolderPath('MyDocuments');downloads=(New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path} | ConvertTo-Json -Compress";
  return new Promise(resolve => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 10000, windowsHide: true }, (err, out) => {
    let found = {};
    try { if (!err) found = JSON.parse(out); } catch (_) {}
    for (const key of Object.keys(fallback)) if (typeof found[key] === 'string' && path.isAbsolute(found[key])) fallback[key] = found[key];
    resolve(fallback);
  }));
}

const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

class ReceiveDest {
  constructor({ file, getRoots = () => [], pickFolder = null, knownFolders = askKnownFolders }) {
    Object.assign(this, { file, getRoots, pickFolder, knownFolders });
  }

  async options() {
    if (!this.known) this.known = this.knownFolders();
    const k = await this.known;
    const list = [
      { id: 'desktop', name: '바탕화면', dir: k.desktop },
      { id: 'downloads', name: '다운로드 › 받은파일', dir: path.join(k.downloads, '받은파일'), create: true },
      { id: 'documents', name: '문서', dir: k.documents }
    ];
    (this.getRoots() || []).forEach((dir, i) => list.push({ id: 'work' + i, name: '작업 폴더 › ' + (path.basename(dir) || dir), dir }));
    return list;
  }

  saved() {
    try {
      const { dir } = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return typeof dir === 'string' && path.isAbsolute(dir) ? dir : null;
    } catch (_) { return null; }
  }

  async current(options) {
    const list = options || await this.options();
    const dir = this.saved();
    return !dir ? list[0] : list.find(o => same(o.dir, dir)) || { id: 'custom', name: path.basename(dir) || dir, dir };
  }

  async state() {
    const options = await this.options();
    const now = await this.current(options);
    if (now.id === 'custom') options.push(now);
    return { options: options.map(({ id, name }) => ({ id, name })), current: { id: now.id, name: now.name, dir: now.dir }, canPick: !!this.pickFolder };
  }

  async save(dir) {
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    await fsp.writeFile(this.file, JSON.stringify({ dir }), 'utf8');
  }

  async choose(id) {
    if (id === 'pick' && this.pickFolder) {
      // PC에서 고를 때까지 기다리지 않는다. 화면은 잠시 뒤 다시 읽어 바뀐 곳을 보여 준다.
      Promise.resolve(this.pickFolder()).then(dir => dir && this.save(dir)).catch(() => {});
      return { ...await this.state(), picking: true };
    }
    if (id !== 'custom') {
      const option = (await this.options()).find(o => o.id === id);
      if (!option) throw new TransferError('고를 수 없는 폴더입니다.');
      await this.save(option.dir);
    }
    return this.state();
  }

  // 저장할 폴더를 준비한다. 없어진 폴더를 몰래 다른 곳으로 바꾸지 않고 알린다.
  async ready() {
    const now = await this.current();
    if (now.create) await fsp.mkdir(now.dir, { recursive: true });
    try { if ((await fsp.stat(now.dir)).isDirectory()) return now; } catch (_) {}
    throw new TransferError(`저장할 폴더(${now.name})를 찾을 수 없습니다. 저장할 곳을 다시 골라 주세요.`, 409);
  }
}

module.exports = { ReceiveDest };
