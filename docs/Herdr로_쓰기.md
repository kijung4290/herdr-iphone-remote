# Herdr로 쓰기

이 저장소의 기본 방식입니다. 설치 순서는 [README](../README.md#2-설치)에 있고, 여기에는 작업 폴더 정하기, VS Code에서 옮기는 법, 돌아가는 방법을 적었습니다.

## 작업 폴더 정하기
옮기기 탭에 보일 폴더를 정하려면 이렇게 설치합니다. 한 번 정하면 다음 업데이트에도 남습니다.

```powershell
powershell -ExecutionPolicy Bypass -Command "& .\install.ps1 -RemoteHost herdr -Folders 'D:\작업','D:\문서'"
```

정하지 않으면 지금 고른 터미널의 폴더가 보입니다. 접속 주소는 `%LOCALAPPDATA%\vscode-remote\state.json`에 적혀 있습니다.

## VS Code에서 옮겨 온다면
1. `install.bat herdr`를 실행합니다. 아이폰 주소, 알림 등록, 작업 기록, 복사 기록은 그대로 이어집니다.
2. VS Code를 끄고 아이폰에서 작업실이 잘 보이는지 확인합니다.
3. PC를 한 번 다시 시작해 저절로 켜지는지 확인합니다.
4. 관리자 도우미를 설치했다면 `admin\install-admin-remote.ps1`을 다시 실행합니다. 작업 스케줄러의 이름이 `HerdrRemote-…`로 바뀝니다. (안 해도 동작은 같습니다)
5. 이제 VS Code를 지워도 됩니다. 확장이 남아 있어도 `mode.json`을 보고 쉬므로 충돌하지 않습니다.

다시 VS Code로 돌아가려면 `install.bat vscode`를 실행하고 PC를 다시 시작합니다.

## VS Code 방식과 다른 점
| | VS Code 방식 | Herdr 방식 |
|---|---|---|
| 새 작업 | VS Code 터미널 탭 | Herdr 탭 |
| PC에서 창을 닫으면 | 터미널도 끝남 | 터미널이 계속 돌고, 다시 열면 이어짐 |
| 에이전트 상태 | 기록해 둔 상태 | Herdr가 알려 주는 지금 상태(작업 중·답변 필요·완료) |
| 채팅 보기 | VS Code 제안 API 필요(`argv.json`) | 따로 설정할 것 없음 |
| 옮기기의 작업 폴더 | VS Code에서 연 폴더 | 설치할 때 정한 폴더와, 지금 고른 터미널의 폴더 |
| VS Code 사이드바·탐색기 메뉴 | 있음 | 없음 (Windows 탐색기 Shift+오른쪽 클릭은 그대로) |

## 돌아가는 방법
- `herdr-server.js`가 원래 서버(`extension.js`)를 그대로 불러옵니다. 서버가 `vscode`에게 하던 부탁은 `herdr-host.js`가 받아 Herdr와 Windows에 전합니다. 그래서 두 방식의 화면과 기능이 갈라지지 않습니다.
- `herdr-link.js`는 `hc connect`를 하나 띄워 터미널 목록과 상태 변화를 받습니다. 연결이 끊기거나 응답이 멈추면 목록을 다시 받습니다. 전송 여부가 불분명한 입력은 자동 재전송하지 않습니다.
- 터미널 화면은 휴대폰에서 보고 있는 것만 받습니다. 90초 동안 보지 않으면 그만 받습니다.
- `server.cmd`가 서버를 지켜보다가 멈추면 3초 뒤 다시 켭니다. 서버는 이름 있는 파이프로 하나만 뜹니다.
- 5분 동안 쓰지 않으면 화면·입력용 PowerShell을 내려 메모리를 돌려줍니다.

폴더 이름(`%LOCALAPPDATA%\vscode-remote`, `C:\Program Files\VSCodeRemote`)은 두 방식이 함께 씁니다. 저장한 기록과 알림 설정이 들어 있으니 바꾸거나 지우지 마세요.

## 점검
[접속 허용 범위와 자동 시작 오류 코드](동작_원리.md#접속이-안-될-때)를 먼저 확인하세요.

```powershell
(Invoke-RestMethod http://127.0.0.1:7788/api/state).platform      # herdr
Get-Content "$env:LOCALAPPDATA\vscode-remote\auto-start.log" -Tail 20 -Encoding UTF8
Get-Content "$env:LOCALAPPDATA\vscode-remote\remote-actions.log" -Tail 20 -Encoding UTF8
```

| 증상 | 확인할 것 |
|---|---|
| 작업실에 "Herdr와 연결이 끊겨…" | PC에서 Herdr 실행 |
| 아이폰에서 안 열림 | `auto-start.log`에 `node.exe not found`가 있으면 Node.js 설치 |
| 손으로 다시 켜기 | 시작프로그램의 `HerdrRemoteAutoStart.vbs` 더블클릭 (이미 켜져 있으면 아무 일도 없음) |
