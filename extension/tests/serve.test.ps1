# 가짜 상태만 사용한다. 실제 Tailscale 설정과 저장 파일을 바꾸지 않는다.
param([string]$Library, [string]$File)
$ErrorActionPreference = 'Stop'
. $Library
$status = '{"BackendState":"Running","Self":{"DNSName":"PC.tail1234.ts.net.","UserID":7},"User":{"7":{"LoginName":"PHONE@example.com","DisplayName":"가상 계정"}}}' | ConvertFrom-Json
$ready = '{"TCP":{"443":{"HTTPS":true},"8443":{"HTTPS":true}},"Web":{"pc.tail1234.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:7788"}}},"pc.tail1234.ts.net:8443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8799"}}}},"AllowFunnel":{"pc.tail1234.ts.net:8443":true}}'
function Test-RemoteListener { return $script:listening }
function Invoke-RemoteTailscale([string]$Arguments) {
    if ($Arguments -eq 'serve status --json') { return $script:current }
    if ($Arguments -ne 'serve --bg --https=443 7788') { throw '잘못된 명령' }
    $script:writes++
    if ($script:apply) { $script:current = $ready }
}
function Test-RouteCase([string]$Config, [string]$ErrorCode, [int]$Writes, [bool]$Apply = $true, [bool]$Listening = $true) {
    $script:current = $Config
    $script:writes = 0
    $script:apply = $Apply
    $script:listening = $Listening
    $state = Sync-RemoteServe $status 7788
    if ([string]$state.error -ne $ErrorCode -or $script:writes -ne $Writes) { throw "예상 $ErrorCode/$Writes, 결과 $($state.error)/$script:writes" }
    if ($ErrorCode -and ($state.padUrl -or $state.loginSha256)) { throw '미확인 주소를 저장함' }
    Save-RemoteServeState $File $state
}
Test-RouteCase $ready 'listener' 0 $true $false
Test-RouteCase '{' 'unknown' 0
Test-RouteCase '{}' 'missing' 1 $false
Test-RouteCase ($ready.Replace('7788','77880')) 'occupied' 0
Test-RouteCase ($ready.Replace('443":{"HTTPS":true','443":{"HTTPS":false')) 'occupied' 0
Test-RouteCase ($ready.Replace('8443":true','443":true')) 'funnel' 0
Test-RouteCase ($ready.Replace('7788"}','7788"},"/extra":{"Text":"test"}')) 'occupied' 0
Test-RouteCase ($ready.Replace('pc.tail','other.tail')) 'occupied' 0
Test-RouteCase '{"Foreground":{"fg":{"TCP":{"443":{"HTTPS":true}}}}}' 'occupied' 0
Test-RouteCase '{"TCP":{"8443":{"HTTPS":true}},"Web":{"pc.tail1234.ts.net:8443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:7788"}}}}}' '' 1
$status.Self.UserID = 8
Test-RouteCase $ready 'identity' 0
$status.Self.UserID = 7
Test-RouteCase $ready '' 0
