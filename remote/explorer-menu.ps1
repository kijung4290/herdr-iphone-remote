# 탐색기 우클릭 메뉴에 '아이폰·노트북으로 옮기기'를 등록한다 (내 계정에만, 관리자 권한 필요 없음).
# Windows 11에서는 Shift+오른쪽 클릭하면 바로 보이고, 그냥 오른쪽 클릭하면 '추가 옵션 표시' 안에 있다.
# 지우기: explorer-menu.ps1 -Remove
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$Script = Join-Path $env:LOCALAPPDATA 'vscode-remote\send-to-devices.vbs'
$WScript = Join-Path $env:SystemRoot 'System32\wscript.exe'
foreach ($Kind in @('*', 'Directory')) {
    $KeyPath = "Software\Classes\$Kind\shell\VSCodeRemoteSend"
    if ($Remove) {
        [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($KeyPath, $false)
        continue
    }
    if (-not (Test-Path -LiteralPath $Script)) { throw "send-to-devices.vbs not found: $Script" }
    $Key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($KeyPath)
    $Key.SetValue('MUIVerb', '아이폰·노트북으로 옮기기')
    $Key.SetValue('Icon', "$env:SystemRoot\System32\imageres.dll,-5302")
    $Key.SetValue('MultiSelectModel', 'Player') # 15개 넘게 골라도 메뉴가 사라지지 않게
    $Command = $Key.CreateSubKey('command')
    $Command.SetValue('', "`"$WScript`" //B //Nologo `"$Script`" `"%1`"")
    $Command.Close(); $Key.Close()
}
Write-Output $(if ($Remove) { 'Explorer menu removed.' } else { 'Explorer menu registered.' })
