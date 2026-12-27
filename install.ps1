# 아이폰 ↔ PC 원격 (Tailscale 전용) 설치 스크립트
# 터미널을 누가 맡는지에 따라 두 방식이 있다. 화면과 쓰는 법은 같다.
#   herdr  : 창 없는 서버와 Herdr로 돈다. 기본 (%LOCALAPPDATA%\vscode-remote\app)
#   vscode : VS Code 확장이 서버를 맡는다 (%USERPROFILE%\.vscode\extensions\custom.ai-terminal-studio-1.0.0)
# 고르지 않으면: 전에 고른 방식 → 예전 버전을 VS Code 방식으로 쓰던 PC면 vscode → 그 밖에는 herdr
#   (Herdr 없이 VS Code만 있는 PC에서는 vscode)
# 예) install.bat vscode   또는   install.ps1 -RemoteHost herdr -Folders 'D:\작업'
# 그다음 자동 시작·PC 제어 스크립트를 %LOCALAPPDATA%\vscode-remote 에 복사하고, 로그인할 때 창 없이 실행하도록 시작프로그램에 등록한다.
# 원격 서버는 127.0.0.1:7788 에서만 듣고, tailscale serve 로 내 tailnet 기기에만 공개된다.
# tailscale funnel(인터넷 전체 공개)은 쓰지 않는다.
param(
    [ValidateSet('auto', 'vscode', 'herdr')][string]$RemoteHost = 'auto',
    [string[]]$Folders = @() # herdr 방식의 옮기기 탭에 보일 폴더
)
$ErrorActionPreference = 'Stop'
$Here = $PSScriptRoot
$ExtDir = Join-Path $env:USERPROFILE '.vscode\extensions\custom.ai-terminal-studio-1.0.0'
$RemoteDir = Join-Path $env:LOCALAPPDATA 'vscode-remote'
$StartupDir = [Environment]::GetFolderPath('Startup')
$TailscaleExe = 'C:\Program Files\Tailscale\tailscale.exe'
$CodeExe = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe'
$HerdrExe = Join-Path $env:LOCALAPPDATA 'Programs\herdr-app\herdr-app.exe'
$ModeFile = Join-Path $RemoteDir 'mode.json'

$HasExtension = Test-Path (Join-Path $ExtDir 'extension.js')
$Mode = $null
if (Test-Path -LiteralPath $ModeFile) { try { $Mode = Get-Content -LiteralPath $ModeFile -Raw -Encoding UTF8 | ConvertFrom-Json } catch {} }
if ($RemoteHost -eq 'auto') {
    $RemoteHost = if ($Mode -and $Mode.host -in 'vscode', 'herdr') { $Mode.host }
        elseif ($HasExtension) { 'vscode' } # 방식을 적어 두기 전 버전에서 업데이트하는 경우
        elseif ((Test-Path $CodeExe) -and -not (Test-Path $HerdrExe)) { 'vscode' }
        else { 'herdr' }
}
if (-not $Folders.Count -and $Mode -and $Mode.folders) { $Folders = @($Mode.folders) }
$Herdr = $RemoteHost -eq 'herdr'
$StartupVbs = Join-Path $StartupDir $(if ($Herdr) { 'HerdrRemoteAutoStart.vbs' } else { 'VSCodeRemoteAutoStart.vbs' })
$OtherVbs = Join-Path $StartupDir $(if ($Herdr) { 'VSCodeRemoteAutoStart.vbs' } else { 'HerdrRemoteAutoStart.vbs' })

Write-Host ''
Write-Host "=== 아이폰 PC 원격 (Tailscale) 설치 - $(if ($Herdr) { 'Herdr' } else { 'VS Code' }) 방식 ===" -ForegroundColor Cyan

# 0. 사전 확인
if ($Herdr) {
    if (-not (Test-Path $HerdrExe)) { Write-Host "[주의] Herdr 를 찾지 못했습니다. https://herdr.dev 에서 설치하세요. (VS Code 로 쓰려면 install.bat vscode)" -ForegroundColor Yellow }
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Herdr 방식은 Node.js 가 있어야 합니다. https://nodejs.org 에서 설치한 뒤 다시 실행하세요.' }
} elseif (-not (Test-Path $CodeExe)) {
    Write-Host "[주의] VS Code 를 찾지 못했습니다: $CodeExe" -ForegroundColor Yellow
    Write-Host '       사용자 설치판 VS Code 기준입니다. 다른 경로라면 auto-start-remote.ps1 의 $CodeExe 를 고치세요.' -ForegroundColor Yellow
}
if (-not (Test-Path $TailscaleExe)) {
    Write-Host '[주의] Tailscale 이 설치되어 있지 않습니다. https://tailscale.com/download 에서 설치·로그인하세요.' -ForegroundColor Yellow
}

# 누가 서버를 맡는지 먼저 적는다. 켜져 있던 VS Code 확장은 새 파일을 보고 다시 시작하면서 이것을 읽는다.
New-Item -ItemType Directory -Force -Path $RemoteDir | Out-Null
[IO.File]::WriteAllText($ModeFile, (ConvertTo-Json @{ host = $RemoteHost; folders = @($Folders) }), (New-Object Text.UTF8Encoding $false))

# 1. 서버 파일 (기존 설치가 있으면 백업)
# 백업은 extensions 폴더 밖에 둔다 (안에 두면 VS Code가 같은 확장을 두 번 읽는다)
$AppDir = if ($Herdr) { Join-Path $RemoteDir 'app' } else { $ExtDir }
function Install-App([string]$Target) {
    if (Test-Path (Join-Path $Target 'extension.js')) {
        $backup = Join-Path $RemoteDir ('backups\' + (Split-Path $Target -Leaf) + '-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
        New-Item -ItemType Directory -Force -Path $backup | Out-Null
        Get-ChildItem $Target -Exclude 'node_modules' | Copy-Item -Destination $backup -Recurse -Force
        Write-Host "기존 파일 백업: $backup"
    }
    New-Item -ItemType Directory -Force -Path $Target | Out-Null
    # 설치본에 시험 자료나 개발용 node_modules를 섞지 않는다.
    Get-ChildItem -LiteralPath (Join-Path $Here 'extension') -File |
        Where-Object { $_.Name -ne 'extension.js' } | Copy-Item -Destination $Target -Force
}
function Complete-RemoteApp([string]$Target) {
    # 의존 모듈과 자동 시작 스크립트까지 모두 바뀐 다음에 실행 중인 서버를 다시 시작한다.
    Copy-Item -LiteralPath (Join-Path $Here 'extension\extension.js') -Destination $Target -Force
    (Get-Item -LiteralPath (Join-Path $Target 'extension.js')).LastWriteTime = Get-Date
}
Install-App $AppDir
# Herdr 방식으로 바꿔도 VS Code 확장이 남아 있으면 새 파일로 바꿔 쉬게 한다 (옛 확장은 포트를 차지한다)
if ($Herdr -and $HasExtension) { Install-App $ExtDir }
Write-Host "[1/3] 서버 설치: $AppDir" -ForegroundColor Green

# 라이브러리: 푸시 알림(web-push), 채팅 보기 터미널 해석(@xterm/headless·addon-unicode11), 사이드바 QR(qrcode-generator)
# 없어도 원격 제어는 동작하고 알림·채팅 보기·QR만 꺼진다
$Modules = @('web-push', '@xterm\headless', '@xterm\addon-unicode11', 'qrcode-generator')
if (@($Modules | Where-Object { -not (Test-Path (Join-Path $AppDir "node_modules\$_")) }).Count) {
    if (Get-Command npm -ErrorAction SilentlyContinue) {
        Push-Location $AppDir
        # stderr(npm notice 등)를 PowerShell이 오류로 바꾸지 않게 cmd 안에서 합친다
        try { cmd /c "npm install --omit=dev --no-audit --no-fund --loglevel=error 2>&1" | Out-Host } finally { Pop-Location }
    } else {
        Write-Host '[주의] Node.js(npm)가 없어 알림·채팅 보기 라이브러리를 설치하지 못했습니다. 원격 제어는 그대로 됩니다.' -ForegroundColor Yellow
    }
}

# 채팅 보기: 터미널 출력을 읽는 VS Code 제안 API를 이 확장에만 허용한다 (~/.vscode/argv.json)
# argv.json 은 주석이 들어 있는 파일이라 통째로 다시 쓰지 않고 한 줄만 끼워 넣는다
if (-not $Herdr) {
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
}

# 2. 런타임 스크립트 (state.json·push.json 같은 기존 저장 파일은 건드리지 않음)
# server.cmd 는 돌고 있을 때 덮어쓰면 엉킬 수 있어 내용이 다를 때만 옮긴다
$CmdTarget = Join-Path $RemoteDir 'server.cmd'
$SameCmd = (Test-Path -LiteralPath $CmdTarget) -and (Get-FileHash -LiteralPath $CmdTarget).Hash -eq (Get-FileHash -LiteralPath (Join-Path $Here 'remote\server.cmd')).Hash
Get-ChildItem (Join-Path $Here 'remote') -File | Where-Object { -not ($SameCmd -and $_.Name -eq 'server.cmd') } | Copy-Item -Destination $RemoteDir -Force
if ($Herdr -and $HasExtension) { Complete-RemoteApp $ExtDir }
Complete-RemoteApp $AppDir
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
if (Test-Path -LiteralPath $OtherVbs) { Remove-Item -LiteralPath $OtherVbs -Force } # 방식을 바꾸면 이름만 다른 옛 파일을 지운다
Write-Host "[3/3] 로그인 시 자동 실행 등록: $StartupVbs" -ForegroundColor Green

if ($Herdr) {
    # 지금 바로 켠다. 이 창을 닫아도 꺼지지 않게 탐색기를 거쳐 띄운다.
    $StateFile = Join-Path $RemoteDir 'state.json'
    $Since = Get-Date
    Start-Process explorer.exe -ArgumentList "`"$StartupVbs`""
    Write-Host '원격을 켜는 중입니다. 1분쯤 걸릴 수 있습니다...'
    $Url = ''
    for ($i = 0; $i -lt 90 -and -not $Url; $i++) {
        Start-Sleep -Seconds 1
        if ((Test-Path -LiteralPath $StateFile) -and (Get-Item -LiteralPath $StateFile).LastWriteTime -ge $Since) { try { $Url = (Get-Content -LiteralPath $StateFile -Raw -Encoding UTF8 | ConvertFrom-Json).padUrl } catch {} }
    }
    Write-Host ''
    Write-Host '=== 설치 완료. 다음 순서로 마무리하세요 ===' -ForegroundColor Cyan
    if ($Url) { Write-Host " 1) 접속 주소: $Url" -ForegroundColor Green }
    else { Write-Host " 1) 접속 주소를 아직 받지 못했습니다. Tailscale 로그인과 443번 설정을 확인하세요. 오류는 $RemoteDir\auto-start.log 에 적힙니다." -ForegroundColor Yellow }
    Write-Host ' 2) 아이폰에 Tailscale 앱을 같은 계정으로 로그인 → 사파리에서 주소 열기 → 홈 화면에 추가'
    Write-Host ' 3) 다음부터는 PC에 로그인하면 Herdr 와 원격이 함께 켜집니다.'
    if ($HasExtension) { Write-Host ' 4) VS Code 가 켜져 있으면 끕니다. 이제 원격에는 쓰이지 않습니다.' }
    Write-Host ' (선택) 관리자 권한 창에서도 클릭되게 하려면: admin\install-admin-remote.ps1 실행 (UAC 1회)'
    Write-Host ''
    return
}
Write-Host ''
Write-Host '=== 설치 완료. 다음 순서로 마무리하세요 ===' -ForegroundColor Cyan
Write-Host ' 1) VS Code 를 완전히 껐다가 다시 켭니다. (채팅 보기는 창 새로고침이 아니라 완전히 다시 켜야 켜집니다. 첫 실행 때 창이 한 번 저절로 새로고침될 수 있습니다)'
Write-Host ' 2) 아래 상태 표시줄 [아이폰 원격] 을 누르면 접속 주소(https://<PC이름>.<tailnet>.ts.net)가 뜹니다.'
Write-Host ' 3) 아이폰에 Tailscale 앱을 같은 계정으로 로그인 → 사파리에서 주소 열기 → 홈 화면에 추가'
Write-Host ' (선택) 관리자 권한 창에서도 클릭되게 하려면: admin\install-admin-remote.ps1 실행 (UAC 1회)'
Write-Host ''
