# VS Code로 쓰기

Herdr 대신 VS Code 터미널로 원격을 쓰는 방식입니다. VS Code 확장이 서버를 맡으므로 VS Code를 켜 두어야 합니다. 아이폰 화면과 쓰는 법은 같습니다. 두 방식의 차이는 [Herdr로 쓰기](Herdr로_쓰기.md#vs-code-방식과-다른-점)에 정리했습니다.

## 설치
1. VS Code(사용자 설치판)를 설치합니다. Tailscale 준비는 [README의 1번](../README.md#1-tailscale-준비-처음-한-번)과 같습니다.
2. 명령 창에서 `install.bat vscode`를 실행합니다.
   - Node.js가 있으면 푸시 알림(`web-push`)·채팅 보기(`@xterm/headless`) 라이브러리도 자동 설치합니다. 없어도 원격 제어는 됩니다.
   - 채팅 보기용으로 `%USERPROFILE%\.vscode\argv.json`에 `"enable-proposed-api": ["custom.ai-terminal-studio"]` 한 줄을 넣습니다. (VS Code 제안 API를 이 확장에만 허용)
   - 확장 → `%USERPROFILE%\.vscode\extensions\custom.ai-terminal-studio-1.0.0\`
   - 로그인 시 자동 실행 → 시작프로그램 `VSCodeRemoteAutoStart.vbs` (VS Code도 함께 켭니다)
3. VS Code를 **완전히** 껐다가 다시 켭니다. (창 새로고침만으로는 채팅 보기가 켜지지 않습니다)
4. 아래 상태 표시줄 **📱 아이폰 원격**을 누르면 접속 주소가 뜹니다. 사이드바의 QR을 아이폰 카메라로 찍어도 됩니다.

관리자 도우미의 작업 이름은 `VSCodeRemote-InputAgent`, `VSCodeRemote-PressNo`입니다.

## 평소 사용
- 상태 표시줄 **📱 아이폰 원격** 클릭, 또는 `Ctrl+Shift+P` → **📱 아이폰 원격 연결 다시 적용 (Tailscale)** = 연결 다시 적용
- VS Code 탐색기에서 파일을 오른쪽 클릭해 휴대폰으로 보낼 수 있습니다.
- 원격을 맡은 VS Code 창을 닫으면 남은 창이 15초쯤 뒤 이어받습니다. 모두 꺼져 있으면 `standalone-server.js`가 PC 화면 제어만 이어 갑니다.
- Herdr도 켜져 있으면 Herdr 터미널이 작업실에 함께 나옵니다.

## 채팅 보기가 안 켜질 때
- `argv.json`의 `enable-proposed-api`를 확인하고 VS Code를 완전히 껐다 켭니다. 첫 실행 때 창이 한 번 저절로 새로고침될 수 있습니다.
- `%LOCALAPPDATA%\vscode-remote\remote-actions.log`의 `terminal mirror` 줄을 봅니다.
- 출력은 확장이 켜진 뒤부터 받습니다. 그 전 내용은 모니터 화면으로 봅니다.

## 업데이트
새 버전을 받아 `install.bat`을 다시 실행하고 VS Code를 껐다 켭니다.

## 제거
1. `explorer-menu.ps1 -Remove` 실행 (탐색기 우클릭 메뉴 지우기)
2. `%USERPROFILE%\.vscode\extensions\custom.ai-terminal-studio-1.0.0` 폴더 삭제 (`argv.json`의 `enable-proposed-api` 줄도 지워도 됩니다)
3. 시작프로그램의 `VSCodeRemoteAutoStart.vbs` 삭제
4. `tailscale serve status`에서 HTTPS 443번이 이 원격 전용이고 7788번으로 연결되는지 확인한 뒤 `tailscale serve --https=443 off` 실행
5. (관리자 도우미를 설치했다면) 작업 스케줄러에서 `VSCodeRemote-InputAgent`, `VSCodeRemote-PressNo` 삭제
