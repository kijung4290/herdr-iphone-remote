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
창 없는 원격 서버가 PC 안(`127.0.0.1:7788`)에서 돌고, Tailscale Serve가 HTTPS 443번으로 연결합니다. 서버는 PC와 같은 Tailscale 계정으로 로그인한 기기만 받습니다. 공유기 포트포워딩이 필요 없습니다. 자세한 설명은 [동작 원리](docs/동작_원리.md)에 있습니다.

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
   - **Machines**에서 PC와 아이폰의 기기 키 만료일 확인. 만료됐다면 해당 기기에서 다시 로그인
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
| | `remote-guard.js` | HTTP와 직접 조작에서 접속 주소·출처와 Serve의 로그인 계정 검사 |
| | `file-transfer.js`, `transfer-ui.js`, `outbox.js`, `receive-dest.js`, `transfer-error.js` | 옮기기: 파일·폴더·글 주고받기, PC에서 보낸 목록, 저장할 곳 |
| | `terminal-mirror.js` | 채팅 보기: 터미널 출력을 글자 화면으로 복원 |
| `remote/` | `auto-start-remote.ps1`, `tailscale-serve.ps1` | Herdr와 서버 실행 → Tailscale 계정과 HTTPS 443 설정 확인 → 주소 저장 |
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
원격 서버가 시작된 뒤에는 이 PC에서 약 45초마다 기존 Tailscale HTTPS 주소의 응답을 확인합니다. 첫 실패 후 10초 뒤에도 응답이 없으면 원래 계정과 주소를 확인하고, 443번 경로가 비어 있는 경우에만 다시 연결합니다. 다른 앱이 쓰는 경로는 유지합니다. 계정이 바뀌었거나 PC가 꺼져 있으면 자동 복구할 수 없습니다.

새 버전을 한 번 열어 둔 브라우저에서는 원격 첫 화면을 받지 못할 때 연결 대기 화면이 나타날 수 있습니다. 5초마다 PC 응답을 확인하고 복구되면 자동으로 열립니다. 명령이나 입력한 글은 다시 보내지 않습니다. 403이 표시되면 두 기기에서 로그인한 계정과 접속 주소를 확인하세요.

```powershell
& "C:\Program Files\Tailscale\tailscale.exe" serve status   # https://… (tailnet only) → proxy http://127.0.0.1:7788
Get-NetTCPConnection -LocalPort 7788 -State Listen           # 서버가 떠 있는지
Get-Content "$env:LOCALAPPDATA\vscode-remote\auto-start.log" -Tail 30
```

| 증상 | 확인할 것 |
|---|---|
| 아이폰에서 안 열림 | 아이폰 Tailscale(VPN) 켜짐, PC 절전·종료 여부 |
| 노트북에서 페이지가 열리지 않음 | PC의 Windows 로그인과 양쪽 Tailscale 연결을 확인합니다. PC의 `%LOCALAPPDATA%\vscode-remote\remote-actions.log`에서 `remote HTTPS`를, `auto-start.log`에서 `HTTPS check`를 찾습니다. |
| serve status 비어 있음 | 시작프로그램의 `HerdrRemoteAutoStart.vbs` 더블클릭 |
| https 인증서 오류 | 관리 콘솔 HTTPS Certificates |
| 며칠 뒤 끊김 | Tailscale 기기 키 만료 여부와 로그인 상태 확인 |
| 403 또는 주소가 안 나옴 | PC와 아이폰이 같은 계정인지 확인. [자동 시작 로그의 오류별 조치](docs/동작_원리.md#접속이-안-될-때) 참고 |
| 작업실에 "Herdr와 연결이 끊겨…" | PC에서 Herdr 실행 |
| 서버가 안 켜짐 | `auto-start.log`에 `node.exe not found`가 있으면 Node.js 설치 |
| 채팅 보기 글자가 어긋남 | 그 앱(Claude 등)을 새로 열기, 또는 PC에서 터미널 패널 크기를 한 번 바꾸기 |
| 원격 공유 해제 | 아래 제거 절차에서 원격 전용 443번만 해제 |

## 제거
0. `powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\vscode-remote\explorer-menu.ps1" -Remove` (탐색기 우클릭 메뉴 지우기)
1. 시작프로그램의 `HerdrRemoteAutoStart.vbs` 삭제 → PC 다시 시작
2. `%LOCALAPPDATA%\vscode-remote` 폴더 삭제 (작업 메모와 알림 등록도 함께 지워집니다)
3. `tailscale serve status`에서 443번이 원격 전용이고 `127.0.0.1:7788`로 연결되는지 확인한 뒤 `tailscale serve --https=443 off`를 실행합니다. 다른 서비스가 쓰는 포트는 그대로 둡니다.
4. (관리자 도우미를 설치했다면) 작업 스케줄러에서 `HerdrRemote-InputAgent`, `HerdrRemote-PressNo` 삭제

VS Code 방식은 [VS Code로 쓰기](docs/VS_Code로_쓰기.md#제거)를 보세요.

## 주의
- Windows 전용입니다. 화면 캡처·입력은 PowerShell과 `user32.dll`로 처리합니다.
- 같은 Tailscale 계정의 기기에서 PC를 조작하고 파일을 받을 수 있습니다. 2단계 인증을 켜고 분실한 기기는 Tailscale에서 해제하세요. 공유받은 다른 사용자와 사용자 정보가 없는 태그 기기는 접속할 수 없습니다.
- PC 내부의 프로그램은 여전히 로컬 주소로 접근할 수 있습니다. 신뢰할 수 있는 개인 PC에서 사용하세요.

## 작업을 바꿀 때와 연결이 끊겼을 때

- **초안**은 터미널마다 하나씩, PC 창용으로 하나를 따로 둡니다. 보낼 곳을 바꾸면 상단에 **초안**과 개수가 표시됩니다. 눌러서 이어 쓰거나 복사하거나 지울 수 있습니다. 닫힌 터미널의 글은 복사해서 다른 곳에 붙여 넣으세요.
- 초안은 지금 연 창에만 남습니다. 초안이 있으면 자동 업데이트를 미룹니다. 직접 새로고침하거나 창을 닫으면 사라지므로 보관할 글은 먼저 복사하세요. 첨부와 음성 변환은 시작할 때 선택한 곳에 들어갑니다.
- **연결 끊김**이나 **채팅 끊김**이 뜨면 왼쪽 위의 원형 화살표를 눌러 지금 다시 확인할 수 있습니다. **접속 거부**가 뜨면 원격 주소와 PC·아이폰의 Tailscale 로그인 계정을 확인하세요. 다시 연결할 때 글이나 키를 자동으로 보내지 않습니다. 전송 결과를 받지 못했다면 PC 화면에서 먼저 확인하세요.
- 파일을 보내는 중 **전송 중지**를 누르면 남은 전송을 멈춥니다. 이미 저장한 파일은 그대로 둡니다. 마지막 파일이 저장됐는지는 **보낸 파일 보기·지우기**에서 확인하세요.

## 원격 화면을 보면서 조작하기

- 처음에는 휴대폰 세로 화면 오른쪽에 **작업실**, **명령어**, **키패드**, **옮기기**, **PC 관리**, **설정**이 있습니다. 탭을 누르면 채팅이나 모니터는 위에 남고 아래쪽 도구 안에서만 목록이 움직입니다. 같은 메뉴를 다시 누르거나 **접기**를 누르면 원격 화면이 넓어집니다.
- **명령어**를 열면 **자주 쓰는 명령**이 먼저 나옵니다. **복사·붙여넣기**를 눌러 도구를 바꿀 수 있습니다. 자주 쓰는 명령 버튼은 선택한 터미널에 바로 전송합니다.
- 채팅과 모니터에서 네 모서리가 있는 **전체화면** 버튼을 누르고 **입력**을 열면 메시지와 빠른 키를 보낼 수 있습니다. 보내기 전에 **터미널**과 **PC 창** 중 어디가 선택되어 있는지 확인하세요. **닫기**를 누르면 작성하던 글을 유지한 채 기본 화면으로 돌아갑니다.
- **직접 조작**에서도 네 모서리 모양 버튼으로 전체화면을 켜고 끕니다. 키보드, 특수 키, 마우스 조작 방식, 모니터 전환을 그대로 쓸 수 있습니다. **나가기**는 직접 조작 연결을 끝냅니다.
- 전체화면 조작창의 **점 여섯 개**를 끌어 옮기세요. 한 번 누르면 위아래로 자리를 바꿉니다. **숨기기** 또는 **접기**를 누르면 작은 원형 버튼만 남습니다. 이 버튼도 끌어 옮길 수 있고, 누르면 조작창이 다시 열립니다. 브라우저 전체화면 기능이 없는 환경에서는 주소창이 남을 수 있습니다.
- 휴대폰에서 두 손가락으로 화면을 확대해도 조작창과 접힌 버튼의 크기는 그대로 유지됩니다.

## 명령어에서 복사하고 붙여넣기

- **폰에서 붙이기**는 폰에 복사한 글을 하단 입력창의 커서 위치에 넣습니다. 입력창에서 글을 선택해 두면 그 부분을 바꿉니다. 권한을 허용하지 않았다면 입력창을 길게 눌러 붙여넣으세요.
- **폰에 복사**는 입력창에서 선택한 부분을 복사합니다. 선택이 없으면 전체 글을 복사합니다.
- **선택 복사 → 폰**은 PC에 Ctrl+C를 한 번 보내고 새로 복사한 글을 폰과 입력창에 넣습니다. **일부 선택**은 PC 화면에서 시작점과 끝점을 차례로 누르면 같은 방식으로 복사합니다. **PC 복사본 읽기**는 이미 PC에 복사해 둔 글을 입력창에만 넣습니다.
- **입력창 → PC**는 마지막으로 누른 PC 창에 보냅니다. **붙여넣기**는 PC 클립보드에 입력창 전체 글을 저장하고 Ctrl+V를 보냅니다. 줄바꿈이 있으면 먼저 확인합니다. **한 줄 타이핑**은 탭과 줄바꿈이 없는 글을 엔터 없이 입력합니다. 두 동작 모두 입력창 글을 남깁니다.
- 입력창이 비어 있으면 **붙여넣기**가 꺼집니다. PC에 이미 복사해 둔 내용을 바로 붙이려면 **키패드 → PC 창 → Ctrl+V · PC 복사본**을 사용하세요. 터미널에서 Ctrl+C는 실행 중인 작업을 중단할 수 있습니다.

## 설정에서 화면 배치 바꾸기

1. **설정 → 탭 위치**에서 휴대폰 세로 화면의 메뉴를 왼쪽·오른쪽·아래로 옮깁니다. 휴대폰 가로 화면과 넓은 화면은 **도구 영역 위치**에서 왼쪽·오른쪽을 따로 정할 수 있습니다.
2. **탭 순서와 표시**에서 손잡이를 끌거나 화살표로 순서를 바꿉니다. **표시**를 누르면 해당 탭을 숨기고 **숨김**을 누르면 다시 표시합니다. **저장**을 누르면 적용됩니다. 설정 탭은 숨길 수 없습니다.
3. **빠른 키 위치**로 키 목록을 입력창 위아래에 배치합니다. **빠른 키 버튼 위치**로 펼침 버튼을 좌우로 옮깁니다. **한 줄 스크롤**을 선택하면 키를 옆으로 밀어 볼 수 있습니다. 전체화면의 입력창에도 적용됩니다.
4. 위치와 표시 방식은 사용하는 브라우저에 자동 저장됩니다. **화면 배치 초기화**는 탭 순서와 표시 여부, 위치와 배치만 기본값으로 돌립니다. 터미널·PC 창에서 직접 선택한 키 목록은 유지됩니다.

## 모바일 빠른 키
1. 입력창 옆 **빠른 키**를 누르면 하단에 자주 쓰는 키가 나타납니다. **터미널**과 **PC 창**을 바꾸면 해당 대상에 저장한 키가 표시됩니다. PC 창 키는 PC에서 마지막으로 선택한 창에 전달됩니다.
2. **설정 → 빠른 키 편집**에서 **터미널**이나 **PC 창**을 누릅니다. **키패드**에서도 편집창을 열 수 있습니다. 키를 눌러 1~10개를 선택하세요. 번호가 붙은 키를 다시 누르면 빠집니다. **순서**를 누르면 지금 선택한 키를 끌거나 화살표로 옮길 수 있습니다. **적용 → 저장**을 눌러 마칩니다. 편집 중에는 PC로 입력이 가지 않습니다.
3. 선택한 키와 순서는 현재 브라우저에 저장됩니다. 처음 배치로 돌아가려면 **기본값**을 누른 뒤 **저장**하세요.

**휠 ↑ · 휠 ↓**는 **PC 창 → 빠른 키**의 기본 배열 맨 앞에 있습니다. **설정 → 빠른 키 편집 → 터미널**에서도 두 키를 추가할 수 있습니다. 10개가 이미 선택되어 있으면 번호가 붙은 키 두 개를 먼저 해제하세요. 휠은 PC 마우스가 있는 곳을 스크롤합니다. 선택한 터미널에서 이전 쪽과 다음 쪽을 보려면 **키패드**의 **PgUp · PgDn**을 사용하세요.

**직접 조작**에서는 **특수 키**를 누르고 기본·이동·복사·창·F키 묶음을 선택하거나 좌우로 밀어 바꿀 수 있습니다. 키보드를 띄워 화면 높이가 부족하면 한 줄을 좌우로 밀어 사용합니다.

## 개발용 시험
Windows에서 `extension` 폴더를 열어 `npm ci`, `npm test`를 차례로 실행합니다. 가짜 Herdr와 Tailscale 설정을 사용하므로 시험 중 실제 터미널에 문자를 보내거나 공유 설정을 바꾸지 않습니다.

브라우저 시험은 `PLAYWRIGHT_PATH`에 설치된 Playwright 패키지 경로를 지정하고 해당 버전의 Chromium과 WebKit을 설치한 뒤 실행합니다. 설치된 Chrome을 쓰려면 `CHROMIUM_PATH`에 실행 파일 경로를 지정합니다.

```powershell
node tests/browser-safari.cjs
node tests/browser-reconnect.cjs
node tests/browser-continuity.cjs
node tests/browser-controls.cjs
node tests/browser-rail.cjs
node tests/browser-settings.cjs
node tests/browser-keypad.cjs
node tests/browser-clipboard.cjs
node tests/browser-modifiers.cjs
node tests/browser-offline.cjs
npm run test:browser
```

`browser-controls.cjs`는 WebKit과 Chromium에서 화면 크기를 바꿔 가며 메뉴와 입력창이 겹치는지, 버튼을 누르면 선택한 작업과 입력 대상이 맞는지 확인합니다. 명령 삭제와 PC 전원 작업 취소 시험은 브라우저에서 요청을 가로채 실제 PC로 보내지 않습니다.

`browser-clipboard.cjs`는 폰과 PC의 클립보드를 가짜 데이터로 대체해 선택 영역, 권한 거절, 응답 지연과 중복 탭, 연결 끊김, 여러 줄 붙여넣기 취소를 확인합니다.

- 개인 작업용으로 만든 도구라 환경에 따라 손볼 곳이 있을 수 있습니다.

## 업데이트

**2026-12-28** 휴대폰 세로 화면에 오른쪽 도구 메뉴를 추가했습니다. 채팅·모니터·직접 조작의 전체화면에서 조작창을 옮기고 접을 수 있습니다. `browser-rail.cjs`로 메뉴 전환과 스크롤, 전체화면 입력 대상, 조작창을 끌 때 가짜 PC에 입력이 전달되지 않는지 확인합니다.
새 버전을 받아 `install.bat`을 다시 실행합니다. 원격이 저절로 다시 시작하고, 저장한 작업·메모는 그대로 남습니다.

**2026-12-28** 아이폰에서 채팅과 다섯 메뉴가 입력창 위에 함께 보입니다. ‘보낼 곳’을 누르면 작업을 고를 수 있습니다. 화면을 가로로 돌리면 오른쪽에 메뉴가 열립니다. 전체화면의 채팅 도구와 모니터 조작 도구를 구분하고, 직접 등록한 명령어의 실행 버튼과 삭제 버튼을 분리했습니다.

**2026-12-27** 원격 접속을 PC와 같은 Tailscale 계정으로 제한했습니다. 업데이트할 때 원격 서버와 시작 스크립트를 함께 교체하세요. 연결이 멈추면 Herdr와 아이폰이 각각 다시 연결합니다. 전송 결과를 받지 못한 명령은 자동 재전송하지 않으므로 PC 화면을 먼저 확인하세요.

**2026-12-23 Herdr가 기본이 됐습니다:** 저장소 이름이 `vscode-iphone-remote`에서 `herdr-iphone-remote`로 바뀌었습니다. 옛 주소도 그대로 열립니다. VS Code 방식으로 쓰던 PC는 업데이트해도 그 방식이 유지됩니다.

**2026-12-23 (VS Code 방식):** 창을 여러 개 쓸 때 작업 기록이 지워지거나 원격이 끊긴 채 남던 문제를 고쳤습니다. 이전 버전의 자동 시작은 PC에서 실행 중인 `cloudflared`(Cloudflare 터널)를 모두 종료했습니다. 터널을 쓰신다면 꼭 업데이트하세요.

**2026-12-22 보안 수정:** 이전 버전은 악성 웹페이지가 주소를 위장해(DNS 리바인딩) 원격 서버에 요청을 보낼 수 있었습니다. 꼭 업데이트하세요. 관리자 도우미를 설치했다면 `admin\install-admin-remote.ps1`도 다시 실행합니다.

같은 날 추가: Funnel(인터넷 공개)로 들어온 요청과 같은 PC의 다른 포트 페이지에서 보낸 요청을 거절하고, 다른 페이지가 원격 화면을 끼워 넣지 못하게 했습니다.

관리자 도우미도 바뀌었습니다. 은행 보안 프로그램(TouchEn nxWeb)이 입력을 막을 때 [클릭 잠금 해제]로 풀려면 `admin\install-admin-remote.ps1`을 다시 실행하세요.

## 라이선스
[MIT](LICENSE)
