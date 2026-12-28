param(
    [switch]$TailscaleOnly,
    [switch]$NoLaunchCode,
    [switch]$CheckExisting
)
# 아이폰 원격 자동 시작 (Tailscale 전용).
# mode.json의 host가 herdr이면 Herdr와 숨은 원격 서버(server.cmd)만 켜고, 아니면 예전처럼 VS Code를 켠다.
# 로컬 127.0.0.1:7788 서버를 tailnet 내부 기기에만 HTTPS로 공유한다.
# 주의: tailscale funnel은 인터넷 전체 공개이므로 절대 사용하지 않는다.
$ErrorActionPreference = "Continue"
. (Join-Path $PSScriptRoot 'tailscale-serve.ps1')
$RemoteDir = "$env:LOCALAPPDATA\vscode-remote"
$CodeExe = "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe"
$StandaloneJs = "$RemoteDir\standalone-server.js"
$StateFile = "$RemoteDir\state.json"
$LogFile = "$RemoteDir\auto-start.log"
$TailscaleExe = "C:\Program Files\Tailscale\tailscale.exe"
$Port = 7788
$HerdrExe = "$env:LOCALAPPDATA\Programs\herdr-app\herdr-app.exe"
$HerdrMode = $false
try { $HerdrMode = ((Get-Content -LiteralPath "$RemoteDir\mode.json" -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json).host -eq 'herdr') } catch {}

New-Item -ItemType Directory -Force -Path $RemoteDir | Out-Null

function Write-Log([string]$Message) {
    try {
        if ((Test-Path -LiteralPath $LogFile) -and ((Get-Item -LiteralPath $LogFile).Length -gt 102400)) {
            [IO.File]::WriteAllText($LogFile, "", (New-Object System.Text.UTF8Encoding $false))
        }
        $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss.fff') [PID:$PID] $Message"
        [IO.File]::AppendAllText($LogFile, "$line`r`n", (New-Object System.Text.UTF8Encoding $false))
    } catch {}
}

# 중복 실행 방지용 Windows Named Mutex
# - 부팅 시 시작프로그램(VBS)과 작업 스케줄러가 겹쳐 실행되어도 1개 인스턴스만 VS Code를 띄운다.
# - 확장에서 -TailscaleOnly로 호출한 경우 진행 중인 부팅 스크립트가 끝날 때까지 잠시 기다린 뒤 필요한 경우에만 갱신한다.
$mutex = New-Object System.Threading.Mutex($false, "Local\VSCodeRemoteAutoStart")
$hasLock = $false
try {
    try {
        $waitMs = if ($TailscaleOnly) { 20000 } else { 0 }
        $hasLock = $mutex.WaitOne($waitMs)
    } catch [System.Threading.AbandonedMutexException] {
        $hasLock = $true
    }
    if (-not $hasLock) {
        Write-Log "skip: another auto-start instance is already running (TailscaleOnly=$TailscaleOnly)"
        exit 0
    }

    Write-Log "start (TailscaleOnly=$TailscaleOnly, NoLaunchCode=$NoLaunchCode, Herdr=$HerdrMode)"

    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8

    # 부팅 직후 실행되는 VS Code가 사용자 PATH(npm 전역 CLI 등)를 빠뜨리지 않도록 레지스트리 PATH 동기화
    function Sync-RegistryPath {
        $machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
        $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
        $merged = New-Object System.Collections.Generic.List[string]
        $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
        foreach ($part in (($machinePath, $userPath, $env:PATH) -join ';') -split ';') {
            $trimmed = $part.Trim()
            if ($trimmed -and $seen.Add($trimmed)) {
                $merged.Add($trimmed)
            }
        }
        if ($merged.Count -gt 0) {
            $env:PATH = $merged -join ';'
        }
    }
    Sync-RegistryPath

    function Test-PortListening {
        return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
    }

    # GUI VS Code 메인 프로세스만 판별한다 (standalone-server.js용 ELECTRON_RUN_AS_NODE, 하위 렌더러, CLI 제외).
    function Test-VSCodeGuiRunning {
        $withWindow = Get-Process Code -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
        if ($withWindow) { return $true }
        $mainProcs = Get-CimInstance Win32_Process -Filter "Name = 'Code.exe'" -ErrorAction SilentlyContinue |
            Where-Object {
                $cmd = [string]$_.CommandLine
                $cmd -and ($cmd -notmatch 'standalone-server\.js|--type=|--node-ipc|--status|cli\.js')
            }
        return [bool]$mainProcs
    }

    # 이름 있는 파이프로 확인한다: Herdr 코어(터미널을 맡는 쪽)와 원격 서버는 저마다 파이프를 하나씩 열어 둔다
    function Test-Pipe([string]$Name) {
        try { return [bool]([IO.Directory]::GetFiles('\\.\pipe\') | Where-Object { $_ -eq "\\.\pipe\$Name" }) } catch { return $false }
    }

    function Start-HerdrRemote {
        # Herdr는 로그인할 때 스스로 켜진다. 코어가 뜬 다음에 서버를 켜야 터미널이 서버의 환경을 물려받지 않는다.
        $core = "herdr-core-$env:USERNAME-default.sock"
        if (-not $NoLaunchCode) {
            for ($i = 0; $i -lt 45 -and -not (Get-Process herdr-app -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Seconds 1 }
            if (-not (Get-Process herdr-app -ErrorAction SilentlyContinue)) {
                if (Test-Path -LiteralPath $HerdrExe) { Write-Log "launching Herdr"; Start-Process -FilePath $HerdrExe }
                else { Write-Log "Herdr not found: $HerdrExe" }
            }
            for ($i = 0; $i -lt 30 -and -not (Test-Pipe $core); $i++) { Start-Sleep -Seconds 1 }
        }
        Write-Log "herdr core=$(Test-Pipe $core)"

        if (Test-Pipe "remote-herdr-server-$env:USERNAME") { Write-Log "remote server already running"; return }
        $node = @("$env:ProgramFiles\nodejs\node.exe", (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)) |
            Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
        if (-not $node) { Write-Log "node.exe not found; the remote server cannot start"; return }
        $env:REMOTE_NODE = $node
        Start-Process -FilePath "$RemoteDir\server.cmd" -WindowStyle Hidden
        for ($i = 0; $i -lt 30 -and -not (Test-PortListening); $i++) { Start-Sleep -Milliseconds 500 }
        Write-Log "remote server started; port $Port listening=$(Test-PortListening)"
    }
    if ($HerdrMode -and -not $TailscaleOnly) { Start-HerdrRemote }

    # 1. Tailscale이 로그인·연결(Running)될 때까지 대기 (-TailscaleOnly는 최대 15초, 부팅 시 최대 60초)
    $ts = $null
    $tsWaitMax = if ($TailscaleOnly) { 15 } else { 60 }
    $waitUntil = (Get-Date).AddSeconds($tsWaitMax)
    while ((Get-Date) -lt $waitUntil) {
        $ts = Get-RemoteTailscaleJson 'status --json'
        if ($ts -and $ts.BackendState -eq "Running") { break }
        Start-Sleep -Seconds 1
    }
    $tsState = if ($ts) { $ts.BackendState } else { "unavailable" }
    Write-Log "tailscale state=$tsState"

    if (-not $TailscaleOnly -and -not $HerdrMode) {
        # 2. Herdr 등 다른 자동 실행 앱이 동시에 올라오는 부팅 초반에는 잠시 숨을 고른 뒤 GUI VS Code가 없을 때만 1회 실행
        if (-not $NoLaunchCode -and -not (Test-VSCodeGuiRunning) -and (Test-Path -LiteralPath $CodeExe)) {
            $herdrBooting = Get-Process herdr-app, herdr-core -ErrorAction SilentlyContinue |
                Where-Object { try { ((Get-Date) - $_.StartTime).TotalSeconds -lt 12 } catch { $false } }
            if ($herdrBooting) {
                Write-Log "herdr is starting up; waiting 3s before launching VS Code to ease boot contention"
                Start-Sleep -Seconds 3
            }
            if (-not (Test-VSCodeGuiRunning)) {
                Write-Log "launching VS Code GUI"
                Start-Process -FilePath $CodeExe
            } else {
                Write-Log "VS Code GUI already running after settle"
            }
        } else {
            Write-Log "skip VS Code launch (NoLaunchCode=$NoLaunchCode, GuiRunning=$(Test-VSCodeGuiRunning))"
        }

        # 3. VS Code 확장이 7788 포트를 열 때까지 최대 60초 대기 후, 안 열리면 폴백 서버(standalone-server.js) 실행
        for ($i = 0; $i -lt 60; $i++) {
            if (Test-PortListening) { break }
            Start-Sleep -Seconds 1
        }
        if (-not (Test-PortListening) -and (Test-Path -LiteralPath $CodeExe) -and (Test-Path -LiteralPath $StandaloneJs)) {
            Write-Log "port $Port still closed after 60s; starting standalone-server.js fallback"
            $psi = New-Object System.Diagnostics.ProcessStartInfo
            $psi.FileName = $CodeExe
            $psi.Arguments = "`"$StandaloneJs`""
            $psi.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1"
            $psi.UseShellExecute = $false
            $psi.CreateNoWindow = $true
            [System.Diagnostics.Process]::Start($psi) | Out-Null
            Start-Sleep -Seconds 1
        } else {
            Write-Log "port $Port listening=$(Test-PortListening)"
        }
    }

    # 4. 이 PC의 계정과 443번 전용 경로를 모두 확인한 뒤에만 주소를 알린다.
    if ($CheckExisting) {
        # 자동 점검에서 계정을 변경하거나 일시적인 실패로 동작하던 접속 주소를 지우지 않는다.
        $saved = Get-Content -LiteralPath $StateFile -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
        $identity = Get-RemoteIdentity $ts
        if (-not $identity -or $saved.loginSha256 -ne $identity.LoginSha256 -or $saved.padUrl -ne ('https://' + $identity.Dns)) {
            Write-Log 'HTTPS check: waiting for the original account and address'
            return
        }
        $state = Sync-RemoteServe $ts $Port
        if ($state.error) { Write-Log "HTTPS check: $($state.error)" }
        else { Write-Log 'HTTPS check: route verified' }
        return
    }
    $state = Sync-RemoteServe $ts $Port
    Save-RemoteServeState $StateFile $state
    if ($state.error) { Write-Log "tailscale serve unavailable: $($state.error)" }
    else { Write-Log "tailscale serve verified: HTTPS 443 -> $Port" }
    Write-Log "done"
} catch {
    Write-Log "error: $($_.Exception.Message)"
} finally {
    if ($hasLock) {
        try { $mutex.ReleaseMutex() } catch {}
    }
    if ($mutex) {
        $mutex.Dispose()
    }
}
