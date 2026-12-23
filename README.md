# 아이폰 ↔ VS Code·Herdr 원격 리모컨 (Tailscale 전용)

밖에서 아이폰으로 PC의 터미널과 화면을 이어서 쓰기 위한 도구입니다. **VS Code 방식**과, VS Code 없이 가볍게 도는 **[Herdr 방식](docs/Herdr로_쓰기.md)** 중에 고를 수 있습니다.
아이폰 사파리에서 PC 화면(모니터 1·2)을 보고 터치로 클릭하고, 터미널에서 돌아가는 클로드·코덱스 같은 AI 에이전트에 바로 입력할 수 있습니다.

## 주요 기능
- **PC 화면 보기·터치 클릭**: 모니터 1·2 전환, 확대, 길게 눌러 우클릭·더블클릭, 두 점 터치로 일부 선택·복사
- **🖱️ 직접 조작**: 실시간 화면을 보며 터치·마우스·키보드로 바로 조작, 한글 입력, 터치패드 방식, 확대 ([자세히](docs/직접_조작.md))
- **💬 채팅 보기**: 고른 작업의 터미널 내용을 사진이 아닌 글자로 휴대폰 폭에 맞춰 보기 (끊긴 문장 잇기, 옆 대시보드 접기), 길게 눌러 복사 ([자세히](docs/작업실_기능.md#-채팅-보기))
- **터미널 입력**: 열린 터미널 선택, 자주 쓰는 명령 버튼(`/resume`, `/model` 등), 키패드·빠른 키(Enter·방향키·Ctrl+C·마우스 휠)
- **AI 작업실**: 클로드·코덱스·안티그래비티·OpenCode 실행, 작업별 세션·메모, 다른 에이전트로 이어 맡기기, 이전 Claude·Codex 대화 이어서 열기 ([자세히](docs/작업실_기능.md))
- **열려 있는 터미널 함께 보기**: PC에 열린 VS Code 터미널과 Herdr 터미널을 작업실에서 바로 선택
- **옮기기**: PC 탐색기에서 Shift+오른쪽 클릭으로 보내면 아이폰 알림으로 받기, 작업 폴더에서 골라 받기, 복사한 글 주고받기, 기기의 파일을 PC로 보내기 ([자세히](docs/옮기기.md))
- **📋 복사 기록**: PC에서 복사한 글을 모아 휴대폰에 복사하거나 PC에 다시 붙여넣기 (켜야 동작, [자세히](docs/옮기기.md#pc에서-복사한-기록))
- **📎 사진·파일 붙이기**: 휴대폰 사진이나 문서를 골라 클로드·코덱스에게 바로 보내기 ([자세히](docs/작업실_기능.md#사진파일-붙이기와-알림))
- **작업 완료 알림**: 에이전트가 끝나거나 입력을 기다리면 아이폰 푸시 알림, 누르면 그 작업으로 바로 이동
- **PC 관리**: 모든 창 최소화, 보안 경고창 닫기, 다시 시작·종료
- **자동 시작**: 로그인하면 Tailscale 연결을 기다렸다가 알아서 켜짐

## 동작 방식
VS Code 확장이 PC 안(`127.0.0.1:7788`)에 서버를 띄우고, `tailscale serve`가 이 포트를 **내 Tailscale 계정 기기에만** HTTPS로 공개합니다. 공유기 포트포워딩이 필요 없습니다. 코드 설명은 [docs/동작_원리.md](docs/동작_원리.md)에 있습니다.


```
아이폰 ──(Tailscale 암호화 연결)──> https://<PC이름>.<tailnet>.ts.net
                                        │  tailscale serve (tailnet only)
                                        ▼
                              http://127.0.0.1:7788
              VS Code 확장 (꺼져 있으면 standalone-server.js)
              또는 숨은 서버 + Herdr (herdr-server.js)
```

> `tailscale funnel`은 인터넷 전체에 공개되므로 쓰지 않습니다.

## 준비물
- Windows 10/11
- VS Code(사용자 설치판), 또는 [Herdr](https://herdr.dev)와 Node.js 22 이상
- Tailscale 계정 (PC·아이폰 같은 계정)

## 1. Tailscale 준비 (처음 한 번)
1. PC와 아이폰에 Tailscale 설치 → **같은 계정**으로 로그인 (https://tailscale.com/download)
2. 관리 콘솔(https://login.tailscale.com/admin)
   - **DNS** 탭 → **MagicDNS**, **HTTPS Certificates** 켜기 (serve가 https 인증서를 받으려면 필요)
   - **Machines** → 이 PC → **Disable key expiry** (며칠 뒤 끊기는 것 방지)
3. PC 트레이의 Tailscale 아이콘 → Preferences → **Run unattended** 켜기 (잠금 화면에서도 연결 유지)

## 2. 설치
1. 이 페이지 위쪽 **Code → Download ZIP**으로 받아 압축을 풉니다. (또는 `git clone`)
2. **`install.bat`을 더블클릭**합니다. VS Code 없이 쓰려면 명령 창에서 `install.bat herdr`를 실행하고 [Herdr로 쓰기](docs/Herdr로_쓰기.md)를 따릅니다. 아래는 VS Code 방식입니다.
   - Node.js가 있으면 푸시 알림(`web-push`)·채팅 보기(`@xterm/headless`) 라이브러리도 자동 설치합니다. 없어도 원격 제어는 됩니다.
   - 채팅 보기용으로 `%USERPROFILE%\.vscode\argv.json`에 `"enable-proposed-api": ["custom.ai-terminal-studio"]` 한 줄을 넣습니다. (VS Code 제안 API를 이 확장에만 허용)
   - 확장 → `%USERPROFILE%\.vscode\extensions\custom.ai-terminal-studio-1.0.0\`
   - 원격 스크립트 → `%LOCALAPPDATA%\vscode-remote\`
   - 로그인 시 자동 실행 → 시작프로그램 `VSCodeRemoteAutoStart.vbs`
3. VS Code를 **완전히** 껐다가 다시 켭니다. (창 새로고침만으로는 채팅 보기가 켜지지 않습니다)
4. 아래 상태 표시줄 **📱 아이폰 원격**을 누르면 접속 주소가 뜹니다. 사이드바의 QR을 아이폰 카메라로 찍어도 됩니다.
5. 아이폰 사파리에서 주소 열기 → 공유 → **홈 화면에 추가**

### (선택) 관리자 권한 창에서도 클릭되게 하기
보안 프로그램·관리자 권한 창이 앞에 있으면 Windows가 일반 권한의 클릭·키 입력을 막습니다.
`admin\install-admin-remote.ps1`을 오른쪽 클릭 → **PowerShell에서 실행** (UAC 1회).
작업 스케줄러에 `VSCodeRemote-InputAgent`(Herdr 방식은 `HerdrRemote-InputAgent`, 로그온 시 최고 권한 입력 도우미, 127.0.0.1:7789)가 등록됩니다.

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
- VS Code 상태 표시줄 **📱 아이폰 원격** 클릭 = 연결 다시 적용
- 또는 `Ctrl+Shift+P` → **📱 아이폰 원격 연결 다시 적용 (Tailscale)**

## 폴더 구성
| 폴더 | 파일 | 역할 |
|---|---|---|
| `extension/` | `extension.js` | 확장 본체, 7788 서버, 상태 표시줄, 명령 |
| | `mobile-page.js` | 아이폰 화면(HTML) |
| | `agent-workspace.js`, `workspace-ui.*` | 에이전트·작업 세션 관리 |
| | `agent-sessions.js` | 이전 대화 목록, 실행 중인 Claude 찾기 |
| | `herdr-terminals.js` | (VS Code 방식에서 Herdr도 쓸 때) Herdr 터미널 목록·화면·입력 |
| | `herdr-server.js`, `herdr-host.js`, `herdr-link.js` | Herdr 방식: 숨은 서버의 시작점, VS Code 대신 답하는 계층, Herdr 연결 |
| | `live-ui.*`, `live-control.js`, `ws-lite.js` | 직접 조작: 화면, 연결 |
| | `clip-history.js`, `clip-ui.js` | PC에서 복사한 글의 기록 |
| | `page-kit.js`, `web-app.js`, `port-watch.js` | 화면 공통 도구, 웹앱·알림 설정, 창 이어받기 |
| | `remote-guard.js` | 요청이 내 PC·Tailscale 주소에서 왔는지 검사 |
| | `file-transfer.js`, `transfer-ui.js`, `outbox.js`, `receive-dest.js`, `transfer-error.js` | 옮기기: 파일·폴더·글 주고받기, PC에서 보낸 목록, 저장할 곳 |
| | `terminal-mirror.js` | 채팅 보기: 터미널 출력을 글자 화면으로 복원 |
| `remote/` | `auto-start-remote.ps1` | Tailscale 연결 대기 → VS Code(또는 Herdr와 서버) 실행 → `tailscale serve --bg 7788` → 주소 저장 |
| | `standalone-server.js` | VS Code가 꺼져 있을 때 대신 7788을 여는 폴백 서버 |
| | `server.cmd` | Herdr 방식의 서버를 켜고, 멈추면 다시 켜기 |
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
| serve status 비어 있음 | 상태 표시줄 📱 아이폰 원격 클릭 |
| https 인증서 오류 | 관리 콘솔 HTTPS Certificates |
| 며칠 뒤 끊김 | Key expiry 해제 여부 |
| 채팅 보기가 안 켜짐 | `argv.json`의 enable-proposed-api, VS Code 완전 재시작, `remote-actions.log`의 `terminal mirror` 줄 |
| 채팅 보기 글자가 어긋남 | 그 앱(Claude 등)을 새로 열기, 또는 PC에서 터미널 패널 크기를 한 번 바꾸기 |
| 공개 해제 | `tailscale serve reset` |

## 제거
0. `powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\vscode-remote\explorer-menu.ps1" -Remove` (탐색기 우클릭 메뉴 지우기)
1. `%USERPROFILE%\.vscode\extensions\custom.ai-terminal-studio-1.0.0` 폴더 삭제 (`argv.json`의 `enable-proposed-api` 줄도 지워도 됩니다)
2. 시작프로그램의 `VSCodeRemoteAutoStart.vbs`(Herdr 방식은 `HerdrRemoteAutoStart.vbs`) 삭제. Herdr 방식이면 PC를 다시 시작한 뒤 `%LOCALAPPDATA%\vscode-remote\app` 폴더도 삭제
3. `tailscale serve reset`
4. (관리자 도우미를 설치했다면) 작업 스케줄러에서 `VSCodeRemote-InputAgent`, `VSCodeRemote-PressNo`(Herdr 방식은 `HerdrRemote-…`) 삭제

## 주의
- Windows 전용입니다. 화면 캡처·입력은 PowerShell과 `user32.dll`로 처리합니다.
- 이 도구는 PC를 원격으로 조작합니다. Tailscale 계정 보안(2단계 인증)을 꼭 켜 두세요. 같은 tailnet에 들어온 기기는 모두 접속해 PC를 조작하고 작업 폴더의 파일을 받을 수 있습니다.
- 개인 작업용으로 만든 도구라 환경에 따라 손볼 곳이 있을 수 있습니다.

## 업데이트
새 버전을 받아 `install.bat`을 다시 실행하고 VS Code를 껐다 켭니다. 저장한 작업·메모는 그대로 남습니다. Herdr 방식은 저절로 다시 시작하므로 따로 할 일이 없습니다.

**2026-12-23 Herdr 방식 추가:** VS Code 없이 Herdr만으로 쓸 수 있습니다. 기존 사용자는 아무것도 바뀌지 않으며, 옮기려면 `install.bat herdr`를 실행합니다.

**2026-12-23:** VS Code 창을 여러 개 쓸 때 작업 기록이 지워지거나 원격이 끊긴 채 남던 문제를 고쳤습니다. 이전 버전의 자동 시작은 PC에서 실행 중인 `cloudflared`(Cloudflare 터널)를 모두 종료했습니다. 터널을 쓰신다면 꼭 업데이트하세요.

**2026-12-22 보안 수정:** 이전 버전은 악성 웹페이지가 주소를 위장해(DNS 리바인딩) 원격 서버에 요청을 보낼 수 있었습니다. 꼭 업데이트하세요. 관리자 도우미를 설치했다면 `admin\install-admin-remote.ps1`도 다시 실행합니다.

같은 날 추가: Funnel(인터넷 공개)로 들어온 요청과 같은 PC의 다른 포트 페이지에서 보낸 요청을 거절하고, 다른 페이지가 원격 화면을 끼워 넣지 못하게 했습니다.

관리자 도우미도 바뀌었습니다. 은행 보안 프로그램(TouchEn nxWeb)이 입력을 막을 때 [클릭 잠금 해제]로 풀려면 `admin\install-admin-remote.ps1`을 다시 실행하세요.

## 라이선스
[MIT](LICENSE)
