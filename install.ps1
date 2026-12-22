# 아이폰 ↔ VS Code 원격 (Tailscale 전용) 설치 스크립트
# 1. VS Code 확장을 %USERPROFILE%\.vscode\extensions\custom.ai-terminal-studio-1.0.0 에 복사
# 2. 자동 시작·폴백 서버·PC 제어 스크립트를 %LOCALAPPDATA%\vscode-remote 에 복사
# 3. 로그인할 때 auto-start-remote.ps1 을 창 없이 실행하도록 시작프로그램에 VBS 등록
# 원격 서버는 127.0.0.1:7788 에서만 듣고, tailscale serve 로 내 tailnet 기기에만 공개된다.
# tailscale funnel(인터넷 전체 공개)은 쓰지 않는다.
$ErrorActionPreference = 'Stop'
$Here = $PSScriptRoot
$ExtDir = Join-Path $env:USERPROFILE '.vscode\extensions\custom.ai-terminal-studio-1.0.0'
$RemoteDir = Join-Path $env:LOCALAPPDATA 'vscode-remote'
$StartupVbs = Join-Path ([Environment]::GetFolderPath('Startup')) 'VSCodeRemoteAutoStart.vbs'
$TailscaleExe = 'C:\Program Files\Tailscale\tailscale.exe'
$CodeExe = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe'

Write-Host ''
Write-Host '=== 아이폰 VS Code 원격 (Tailscale) 설치 ===' -ForegroundColor Cyan

# 0. 사전 확인
if (-not (Test-Path $CodeExe)) {
    Write-Host "[주의] VS Code 를 찾지 못했습니다: $CodeExe" -ForegroundColor Yellow
    Write-Host '       사용자 설치판 VS Code 기준입니다. 다른 경로라면 auto-start-remote.ps1 의 $CodeExe 를 고치세요.' -ForegroundColor Yellow
}
if (-not (Test-Path $TailscaleExe)) {
    Write-Host '[주의] Tailscale 이 설치되어 있지 않습니다. https://tailscale.com/download 에서 설치·로그인하세요.' -ForegroundColor Yellow
}

# 1. VS Code 확장 (기존 설치가 있으면 백업)
# 백업은 extensions 폴더 밖에 둔다 (안에 두면 VS Code가 같은 확장을 두 번 읽는다)
if (Test-Path (Join-Path $ExtDir 'extension.js')) {
    $backup = Join-Path $RemoteDir ('backups\extension-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    New-Item -ItemType Directory -Force -Path $backup | Out-Null
    Get-ChildItem $ExtDir -Exclude 'node_modules' | Copy-Item -Destination $backup -Recurse -Force
    Write-Host "기존 확장 백업: $backup"
}
New-Item -ItemType Directory -Force -Path $ExtDir | Out-Null
Copy-Item (Join-Path $Here 'extension\*') $ExtDir -Recurse -Force
Write-Host "[1/3] VS Code 확장 설치: $ExtDir" -ForegroundColor Green

# 라이브러리: 푸시 알림(web-push), 채팅 보기 터미널 해석(@xterm/headless·addon-unicode11), 사이드바 QR(qrcode-generator)
# 없어도 원격 제어는 동작하고 알림·채팅 보기·QR만 꺼진다
$Modules = @('web-push', '@xterm\headless', '@xterm\addon-unicode11', 'qrcode-generator')
if (@($Modules | Where-Object { -not (Test-Path (Join-Path $ExtDir "node_modules\$_")) }).Count) {
    if (Get-Command npm -ErrorAction SilentlyContinue) {
        Push-Location $ExtDir
        # stderr(npm notice 등)를 PowerShell이 오류로 바꾸지 않게 cmd 안에서 합친다
        try { cmd /c "npm install --omit=dev --no-audit --no-fund --loglevel=error 2>&1" | Out-Host } finally { Pop-Location }
    } else {
        Write-Host '[주의] Node.js(npm)가 없어 알림·채팅 보기 라이브러리를 설치하지 못했습니다. 원격 제어는 그대로 됩니다.' -ForegroundColor Yellow
    }
}

# 채팅 보기: 터미널 출력을 읽는 VS Code 제안 API를 이 확장에만 허용한다 (~/.vscode/argv.json)
# argv.json 은 주석이 들어 있는 파일이라 통째로 다시 쓰지 않고 한 줄만 끼워 넣는다
$ArgvJson = Join-Path $env:USERPROFILE '.vscode\argv.json'
$ExtId = 'custom.ai-terminal-studio'
$argvText = if (Test-Path $ArgvJson) { [IO.File]::ReadAllText($ArgvJson) } else { '' }
if ($argvText.Contains("`"$ExtId`"")) {
    Write-Host '채팅 보기 허용: 이미 되어 있음'
} elseif ($argvText -match '"enable-proposed-api"') {
    Write-Host "[주의] $ArgvJson 의 enable-proposed-api 목록에 `"$ExtId`" 를 직접 추가하세요. (채팅 보기용)" -ForegroundColor Yellow
} else {
    $open = [regex]::Match($argvText, '(?m)^\s*\{')
    if ($open.Success) {
        $rest = $argvText.Substring($open.Index + $open.Length) -replace '(?m)^\s*//.*$', ''
        $comma = if ($rest -match '"') { ',' } else { '' }
        $argvText = $argvText.Insert($open.Index + $open.Length, "`r`n`t`"enable-proposed-api`": [`"$ExtId`"]$comma")
    } else {
        $argvText = "{`r`n`t`"enable-proposed-api`": [`"$ExtId`"]`r`n}`r`n"
    }
    New-Item -ItemType Directory -Force -Path (Split-Path $ArgvJson) | Out-Null
    [IO.File]::WriteAllText($ArgvJson, $argvText, (New-Object Text.UTF8Encoding $false))
    Write-Host "채팅 보기 허용: $ArgvJson 에 enable-proposed-api 추가"
}

# 2. 런타임 스크립트 (state.json·push.json 같은 기존 저장 파일은 건드리지 않음)
New-Item -ItemType Directory -Force -Path $RemoteDir | Out-Null
Copy-Item (Join-Path $Here 'remote\*') $RemoteDir -Force
Write-Host "[2/3] 원격 스크립트 복사: $RemoteDir" -ForegroundColor Green
# 탐색기 우클릭 메뉴 '아이폰·노트북으로 옮기기' (내 계정에만 등록)
& (Join-Path $RemoteDir 'explorer-menu.ps1') | Out-Null

# 3. 시작프로그램 등록 (사용자 이름이 한글이어도 깨지지 않게 UTF-16 으로 저장)
$autoStart = Join-Path $RemoteDir 'auto-start-remote.ps1'
$vbs = @"
Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""$autoStart""", 0, False
"@
Set-Content -Path $StartupVbs -Value $vbs -Encoding Unicode
Write-Host "[3/3] 로그인 시 자동 실행 등록: $StartupVbs" -ForegroundColor Green

Write-Host ''
Write-Host '=== 설치 완료. 다음 순서로 마무리하세요 ===' -ForegroundColor Cyan
Write-Host ' 1) VS Code 를 완전히 껐다가 다시 켭니다. (채팅 보기는 창 새로고침이 아니라 완전히 다시 켜야 켜집니다. 첫 실행 때 창이 한 번 저절로 새로고침될 수 있습니다)'
Write-Host ' 2) 아래 상태 표시줄 [아이폰 원격] 을 누르면 접속 주소(https://<PC이름>.<tailnet>.ts.net)가 뜹니다.'
Write-Host ' 3) 아이폰에 Tailscale 앱을 같은 계정으로 로그인 → 사파리에서 주소 열기 → 홈 화면에 추가'
Write-Host ' (선택) 관리자 권한 창에서도 클릭되게 하려면: admin\install-admin-remote.ps1 실행 (UAC 1회)'
Write-Host ''
