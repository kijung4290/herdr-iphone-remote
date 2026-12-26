# 아이폰 ↔ Herdr 원격 리모컨 (Tailscale 전용)

밖에서 아이폰으로 PC의 [Herdr](https://herdr.dev) 터미널과 화면을 이어서 쓰기 위한 도구입니다.
아이폰 사파리에서 PC 화면(모니터 1·2)을 보고 터치로 클릭하고, Herdr에서 돌아가는 클로드·코덱스 같은 AI 에이전트에 바로 입력할 수 있습니다.
창 없이 뒤에서 가볍게 돌고, PC에서 Herdr 창을 닫아도 작업이 이어집니다. Herdr 대신 VS Code 터미널로도 쓸 수 있습니다([VS Code로 쓰기](docs/VS_Code로_쓰기.md)).

## 주요 기능
- **PC 화면 보기·터치 클릭**: 모니터 1·2 전환, 확대, 길게 눌러 우클릭·더블클릭, 두 점 터치로 일부 선택·복사
- **🖱️ 직접 조작**: 실시간 화면을 보며 터치·마우스·키보드로 바로 조작, 한글 입력, 터치패드 방식, 확대 ([자세히](docs/직접_조작.md))
- **💬 채팅 보기**: 고른 작업의 터미널 내용을 사진이 아닌 글자로 휴대폰 폭에 맞춰 보기 (끊긴 문장 잇기, 옆 대시보드 접기), 길게 눌러 복사 ([자세히](docs/작업실_기능.md#-채팅-보기))
- **터미널 입력**: 열린 터미널 선택, 자주 쓰는 명령 버튼(`/resume`, `/model` 등), 키패드·빠른 키(Enter·방향키·Ctrl+C·마우스 휠)
- **AI 작업실**: 클로드·코덱스·안티그래비티·OpenCode 실행, 작업별 세션·메모, 다른 에이전트로 이어 맡기기, 이전 Claude·Codex 대화 이어서 열기 ([자세히](docs/작업실_기능.md))
- **열려 있는 터미널 함께 보기**: PC의 Herdr에 열린 터미널이 이름과 지금 상태(작업 중·답변 필요·완료)와 함께 작업실에 표시. 휴대폰에서 만든 작업은 Herdr 탭으로 열림
- **옮기기**: PC 탐색기에서 Shift+오른쪽 클릭으로 보내면 아이폰 알림으로 받기, 작업 폴더에서 골라 받기, 복사한 글 주고받기, 기기의 파일을 PC로 보내기 ([자세히](docs/옮기기.md))
- **📋 복사 기록**: PC에서 복사한 글을 모아 휴대폰에 복사하거나 PC에 다시 붙여넣기 (켜야 동작, [자세히](docs/옮기기.md#pc에서-복사한-기록))
- **🎤 음성 입력**: 마이크를 누르고 말하면 PC 안의 Whisper가 글자로 바꿔 입력창에 넣기. 음성은 인터넷 서비스로 나가지 않음 (PC에 `faster-whisper` 설치 필요, [자세히](docs/작업실_기능.md#음성으로-입력))
- **📎 사진·파일 붙이기**: 휴대폰 사진이나 문서를 골라 클로드·코덱스에게 바로 보내기 ([자세히](docs/작업실_기능.md#사진파일-붙이기와-알림))
- **작업 완료 알림**: 에이전트가 끝나거나 입력을 기다리면 아이폰 푸시 알림, 누르면 그 작업으로 바로 이동
- **PC 관리**: 모든 창 최소화, 보안 경고창 닫기, 다시 시작·종료
- **자동 시작**: 로그인하면 Herdr와 원격이 알아서 켜지고, 서버가 멈추면 저절로 다시 켜짐

## 동작 방식
창 없는 원격 서버가 PC 안(`127.0.0.1:7788`)에서 돌고, `tailscale serve`가 이 포트를 **내 Tailscale 계정 기기에만** HTTPS로 공개합니다. 공유기 포트포워딩이 필요 없습니다. 자세한 설명은 [docs/동작_원리.md](docs/동작_원리.md)에 있습니다.

```
아이폰 ──(Tailscale 암호화 연결)──> https://<PC이름>.<tailnet>.ts.net
                                        │  tailscale serve (tailnet only)
                                        ▼
                              http://127.0.0.1:7788
                              원격 서버 (Node.js, 창 없음)
                                ├─ 터미널·클로드·코덱스 → Herdr
                                └─ 화면·마우스·키보드·클립보드 → PowerShell
```

> `tailscale funnel`은 인터넷 전체에 공개되므로 쓰지 않습니다.

## 준비물
- Windows 10/11
- [Herdr](https://herdr.dev), [Node.js](https://nodejs.org) 22 이상
- Tailscale 계정 (PC·아이폰 같은 계정)

## 1. Tailscale 준비 (처음 한 번)
1. PC와 아이폰에 Tailscale 설치 → **같은 계정**으로 로그인 (https://tailscale.com/download)
2. 관리 콘솔(https://login.tailscale.com/admin)
   - **DNS** 탭 → **MagicDNS**, **HTTPS Certificates** 켜기 (serve가 https 인증서를 받으려면 필요)
   - **Machines** → 이 PC → **Disable key expiry** (며칠 뒤 끊기는 것 방지)
3. PC 트레이의 Tailscale 아이콘 → Preferences → **Run unattended** 켜기 (잠금 화면에서도 연결 유지)

## 2. 설치
1. 이 페이지 위쪽 **Code → Download ZIP**으로 받아 압축을 풉니다. (또는 `git clone`)
2. **`install.bat`을 더블클릭**합니다.
   - 서버 → `%LOCALAPPDATA%\vscode-remote\app\`, 원격 스크립트 → `%LOCALAPPDATA%\vscode-remote\`
   - 푸시 알림(`web-push`)·채팅 보기(`@xterm/headless`) 라이브러리도 함께 설치합니다.
   - 로그인 시 자동 실행 → 시작프로그램 `HerdrRemoteAutoStart.vbs`
3. 설치가 끝나면 원격이 바로 켜지고 **접속 주소**가 나옵니다.
4. 아이폰 사파리에서 주소 열기 → 공유 → **홈 화면에 추가**

예전에 VS Code 방식으로 설치한 PC에서는 그 방식이 유지됩니다. 옮기려면 명령 창에서 `install.bat herdr`를 실행합니다([옮기는 순서](docs/Herdr로_쓰기.md#vs-code에서-옮겨-온다면)). 작업 폴더를 정하는 법도 같은 문서에 있습니다.

### (선택) 관리자 권한 창에서도 클릭되게 하기
보안 프로그램·관리자 권한 창이 앞에 있으면 Windows가 일반 권한의 클릭·키 입력을 막습니다.
`admin\install-admin-remote.ps1`을 오른쪽 클릭 → **PowerShell에서 실행** (UAC 1회).
작업 스케줄러에 `HerdrRemote-InputAgent`(로그온 시 최고 권한 입력 도우미, 127.0.0.1:7789)와 `HerdrRemote-PressNo`(보안 경고창 닫기)가 등록됩니다.

### (선택) 클로드·코덱스 작업 완료 알림
`%LOCALAPPDATA%\vscode-remote\notify-hook.js`를 훅으로 등록하면 작업 완료·입력 대기 시 아이폰으로 푸시 알림이 옵니다.
`<사용자>`는 본인 Windows 사용자 폴더 이름으로 바꿉니다.

클로드 코드 — `~/.claude/settings.json`
```json
{
  "hooks": {
    "Stop": [
      { "hooks": [ { "type": "command", "command": "node \"C:/Users/<사용자>/AppData/Local/vscode-remote/notify-hook.js\" claude", "timeout": 10 } ] }
    ],
    "Notification": [
      { "hooks": [ { "type": "command", "command": "node \"C:/Users/<사용자>/AppData/Local/vscode-remote/notify-hook.js\" claude", "timeout": 10 } ] }
    ]
  }
}
```

코덱스 — `~/.codex/config.toml`
```toml
notify = ["node", "C:/Users/<사용자>/AppData/Local/vscode-remote/notify-hook.js", "codex"]
```

아이폰에서는 홈 화면 앱으로 연 뒤 알림을 허용합니다.

## 평소 사용
- PC를 켜고 로그인하면 됩니다. 따로 켤 것이 없습니다.
- 원격이 안 될 때는 시작프로그램의 `HerdrRemoteAutoStart.vbs`를 더블클릭합니다. 이미 켜져 있으면 Tailscale 연결만 다시 확인합니다.

## 폴더 구성
| 폴더 | 파일 | 역할 |
|---|---|---|
| `extension/` | `herdr-server.js`, `herdr-host.js`, `herdr-link.js` | 서버의 시작점, 터미널·클립보드 부탁을 Herdr와 Windows에 전하는 계층, Herdr 연결 |
| | `extension.js` | 7788 서버 본체 (VS Code 방식에서는 확장으로도 쓰임) |
| | `mobile-page.js` | 아이폰 화면(HTML) |
| | `agent-workspace.js`, `workspace-ui.*` | 에이전트·작업 세션 관리 |
| | `agent-sessions.js` | 이전 대화 목록, 실행 중인 Claude 찾기 |
| | `herdr-terminals.js` | 키 이름표. VS Code 방식에서는 Herdr 터미널 목록도 맡음 |
| | `live-ui.*`, `live-control.js`, `ws-lite.js` | 직접 조작: 화면, 연결 |
| | `clip-history.js`, `clip-ui.js` | PC에서 복사한 글의 기록 |
| | `voice-ui.js`, `speech.js`, `speech-worker.py` | 음성 입력: 녹음, 서버, PC의 Whisper |
| | `page-kit.js`, `web-app.js`, `port-watch.js` | 화면 공통 도구, 웹앱·알림 설정, 창 이어받기 |
| | `remote-guard.js` | 요청이 내 PC·Tailscale 주소에서 왔는지 검사 |
| | `file-transfer.js`, `transfer-ui.js`, `outbox.js`, `receive-dest.js`, `transfer-error.js` | 옮기기: 파일·폴더·글 주고받기, PC에서 보낸 목록, 저장할 곳 |
| | `terminal-mirror.js` | 채팅 보기: 터미널 출력을 글자 화면으로 복원 |
| `remote/` | `auto-start-remote.ps1` | Herdr와 서버 실행 → Tailscale 연결 대기 → `tailscale serve --bg 7788` → 주소 저장 |
| | `server.cmd` | 서버를 켜고, 멈추면 다시 켜기 |
| | `standalone-server.js` | (VS Code 방식) VS Code가 꺼져 있을 때 대신 여는 서버 |
| | `pc-control.ps1` | 화면 캡처, 마우스·키 입력 |
| | `clipboard-watch.ps1` | 복사한 글 알려 주기 (기록을 켰을 때만 실행) |
| | `live-control.ps1` | 직접 조작: 바뀐 화면 보내기, 마우스·키 입력 |
| | `press-no-admin.ps1` | 보안 경고창의 '아니오' 누르기 |
| | `notify-hook.js` | 에이전트 알림 훅 |
| | `explorer-menu.ps1`, `send-to-devices.vbs` | 탐색기 우클릭 '아이폰·노트북으로 옮기기' 등록·동작 |
| `admin/` | `install-admin-remote.ps1` 외 | (선택) 관리자 권한 입력 도우미 설치 |

## 점검
```powershell
& "C:\Program Files\Tailscale\tailscale.exe" serve status   # https://… (tailnet only) → proxy http://127.0.0.1:7788
Get-NetTCPConnection -LocalPort 7788 -State Listen           # 서버가 떠 있는지
Get-Content "$env:LOCALAPPDATA\vscode-remote\auto-start.log" -Tail 30
```

| 증상 | 확인할 것 |
|---|---|
| 아이폰에서 안 열림 | 아이폰 Tailscale(VPN) 켜짐, PC 절전·종료 여부 |
| serve status 비어 있음 | 시작프로그램의 `HerdrRemoteAutoStart.vbs` 더블클릭 |
| https 인증서 오류 | 관리 콘솔 HTTPS Certificates |
| 며칠 뒤 끊김 | Key expiry 해제 여부 |
| 작업실에 "Herdr와 연결이 끊겨…" | PC에서 Herdr 실행 |
| 서버가 안 켜짐 | `auto-start.log`에 `node.exe not found`가 있으면 Node.js 설치 |
| 채팅 보기 글자가 어긋남 | 그 앱(Claude 등)을 새로 열기, 또는 PC에서 터미널 패널 크기를 한 번 바꾸기 |
| 공개 해제 | `tailscale serve reset` |

## 제거
0. `powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\vscode-remote\explorer-menu.ps1" -Remove` (탐색기 우클릭 메뉴 지우기)
1. 시작프로그램의 `HerdrRemoteAutoStart.vbs` 삭제 → PC 다시 시작
2. `%LOCALAPPDATA%\vscode-remote` 폴더 삭제 (작업 메모와 알림 등록도 함께 지워집니다)
3. `tailscale serve reset`
4. (관리자 도우미를 설치했다면) 작업 스케줄러에서 `HerdrRemote-InputAgent`, `HerdrRemote-PressNo` 삭제

VS Code 방식은 [VS Code로 쓰기](docs/VS_Code로_쓰기.md#제거)를 보세요.

## 주의
- Windows 전용입니다. 화면 캡처·입력은 PowerShell과 `user32.dll`로 처리합니다.
- 이 도구는 PC를 원격으로 조작합니다. Tailscale 계정 보안(2단계 인증)을 꼭 켜 두세요. 같은 tailnet에 들어온 기기는 모두 접속해 PC를 조작하고 작업 폴더의 파일을 받을 수 있습니다.
- 개인 작업용으로 만든 도구라 환경에 따라 손볼 곳이 있을 수 있습니다.

## 업데이트
새 버전을 받아 `install.bat`을 다시 실행합니다. 원격이 저절로 다시 시작하고, 저장한 작업·메모는 그대로 남습니다.

**2026-12-23 Herdr가 기본이 됐습니다:** 저장소 이름이 `vscode-iphone-remote`에서 `herdr-iphone-remote`로 바뀌었습니다. 옛 주소도 그대로 열립니다. VS Code 방식으로 쓰던 PC는 업데이트해도 그 방식이 유지됩니다.

**2026-12-23 (VS Code 방식):** 창을 여러 개 쓸 때 작업 기록이 지워지거나 원격이 끊긴 채 남던 문제를 고쳤습니다. 이전 버전의 자동 시작은 PC에서 실행 중인 `cloudflared`(Cloudflare 터널)를 모두 종료했습니다. 터널을 쓰신다면 꼭 업데이트하세요.

**2026-12-22 보안 수정:** 이전 버전은 악성 웹페이지가 주소를 위장해(DNS 리바인딩) 원격 서버에 요청을 보낼 수 있었습니다. 꼭 업데이트하세요. 관리자 도우미를 설치했다면 `admin\install-admin-remote.ps1`도 다시 실행합니다.

같은 날 추가: Funnel(인터넷 공개)로 들어온 요청과 같은 PC의 다른 포트 페이지에서 보낸 요청을 거절하고, 다른 페이지가 원격 화면을 끼워 넣지 못하게 했습니다.

관리자 도우미도 바뀌었습니다. 은행 보안 프로그램(TouchEn nxWeb)이 입력을 막을 때 [클릭 잠금 해제]로 풀려면 `admin\install-admin-remote.ps1`을 다시 실행하세요.

## 라이선스
[MIT](LICENSE)
