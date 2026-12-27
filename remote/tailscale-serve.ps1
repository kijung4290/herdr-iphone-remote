# 자동 시작에서 불러온다. Tailscale 전체 상태에는 다른 기기 정보도 있으므로 로그에 쓰지 않는다.
function Invoke-RemoteTailscale([string]$Arguments, [int]$TimeoutMs = 5000) {
    if (-not (Test-Path -LiteralPath $TailscaleExe)) { return $null }
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $TailscaleExe
    $info.Arguments = $Arguments
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = [Text.Encoding]::UTF8
    $process = $null
    try {
        $process = [Diagnostics.Process]::Start($info)
        $out = $process.StandardOutput.ReadToEndAsync()
        $err = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit($TimeoutMs)) {
            try { $process.Kill() } catch {}
            return $null
        }
        if ($process.ExitCode -ne 0) { return $null }
        return $out.GetAwaiter().GetResult()
    } catch { return $null }
    finally { if ($process) { $process.Dispose() } }
}

function Get-RemoteTailscaleJson([string]$Arguments) {
    try {
        $raw = Invoke-RemoteTailscale $Arguments
        if ($raw) { return ($raw | ConvertFrom-Json -ErrorAction Stop) }
    } catch {}
    return $null
}

function Get-RemoteIdentity($Status) {
    if ($Status.BackendState -ne 'Running') { return $null }
    $dns = ([string]$Status.Self.DNSName).TrimEnd('.').ToLowerInvariant()
    $id = [string]$Status.Self.UserID
    if ($dns -notmatch '^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$' -or $id -notmatch '^[1-9]\d*$') { return $null }
    $login = ([string]$Status.User.$id.LoginName).ToLowerInvariant()
    if ($login -notmatch '^[!-~]+$' -or $Status.Self.Tags) { return $null }
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $hash = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($login))).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
    return [pscustomobject]@{ Dns = $dns; LoginSha256 = $hash }
}

function Get-RemoteServeRoute($Config, [string]$Dns, [int]$Port) {
    if ($Config -isnot [pscustomobject]) { return 'unknown' }
    $key = $Dns + ':443'
    $web = $Config.Web.$key
    $tcp = $Config.TCP.'443'
    if ($Config.AllowFunnel.$key) { return 'funnel' }
    foreach ($session in $Config.Foreground.PSObject.Properties) {
        if ($session.Value.TCP.'443' -or $session.Value.Web.$key) { return 'occupied' }
    }
    if (-not $web -and -not $tcp) {
        # 443번 포트를 다른 주소나 일시적인 세션이 쓰고 있으면 그대로 둔다.
        if ($Config.Web.PSObject.Properties.Name -match ':443$') { return 'occupied' }
        return 'missing'
    }
    $proxy = $web.Handlers.'/'.Proxy
    if ($tcp.HTTPS -eq $true -and @($web.Handlers.PSObject.Properties).Count -eq 1 -and
        $proxy -in @("http://127.0.0.1:$Port", "http://localhost:$Port")) { return 'ready' }
    return 'occupied'
}

function Test-RemoteListener([int]$Port) {
    # 같은 포트를 차지한 다른 앱을 실수로 공유하지 않는다.
    $response = $null
    try {
        $request = [Net.HttpWebRequest]::Create("http://127.0.0.1:$Port/api/health")
        $request.Proxy = $null
        $request.Method = 'HEAD'
        $request.AllowAutoRedirect = $false
        $request.Timeout = 2000
        $response = $request.GetResponse()
        return ([int]$response.StatusCode -eq 204 -and $response.Headers['X-Herdr-Remote'] -eq '1')
    } catch { return $false }
    finally { if ($response) { $response.Dispose() } }
}

function Sync-RemoteServe($Status, [int]$Port) {
    $identity = Get-RemoteIdentity $Status
    if (-not $identity) { return @{ error = 'identity' } }
    if (-not (Test-RemoteListener $Port)) { return @{ error = 'listener' } }
    $route = Get-RemoteServeRoute (Get-RemoteTailscaleJson 'serve status --json') $identity.Dns $Port
    if ($route -eq 'missing') {
        # 443이 비었을 때만 추가하고, 명령이 끝난 뒤 실제 설정을 다시 확인한다.
        $null = Invoke-RemoteTailscale "serve --bg --https=443 $Port" 20000
        $route = Get-RemoteServeRoute (Get-RemoteTailscaleJson 'serve status --json') $identity.Dns $Port
    }
    if ($route -ne 'ready') { return @{ error = $route } }
    return @{ padUrl = 'https://' + $identity.Dns; loginSha256 = $identity.LoginSha256 }
}

function Save-RemoteServeState([string]$File, [hashtable]$State) {
    $State.updatedAt = (Get-Date).ToString('o')
    $temp = $File + '.new'
    [IO.File]::WriteAllText($temp, ($State | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
    if ([IO.File]::Exists($File)) { [IO.File]::Replace($temp, $File, [NullString]::Value) }
    else { [IO.File]::Move($temp, $File) }
}
