# One-time setup for the iPhone remote's admin features (asks for admin once via UAC).
# 1. HerdrRemote-InputAgent: elevated input helper started at every logon, so taps and
#    keys from the iPhone also reach admin windows (Windows blocks them otherwise).
# 2. HerdrRemote-PressNo: on-demand task that presses "No" on AhnLab dialogs.
# Without Herdr (mode.json) the names start with VSCodeRemote instead. Tasks left under the other name are removed.
# Scripts are copied to Program Files so only admins can change what runs elevated.
param([string]$SourceDir = $PSScriptRoot, [ValidateSet('', 'HerdrRemote', 'VSCodeRemote')][string]$Prefix = '')

if (-not $Prefix) {
    $Prefix = 'VSCodeRemote'
    try { if ((Get-Content -LiteralPath "$env:LOCALAPPDATA\vscode-remote\mode.json" -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json).host -eq 'herdr') { $Prefix = 'HerdrRemote' } } catch {}
}
$OldPrefix = if ($Prefix -eq 'HerdrRemote') { 'VSCodeRemote' } else { 'HerdrRemote' }

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    # Stage to an ASCII-only temp folder so ShellExecute("runas") never mangles Korean paths
    $stage = Join-Path $env:TEMP "vscode-remote-setup"
    New-Item -ItemType Directory -Force -Path $stage | Out-Null
    Copy-Item -Path $PSCommandPath -Destination (Join-Path $stage "install-admin-remote.ps1") -Force
    Copy-Item -Path (Join-Path $SourceDir "pc-control.ps1") -Destination (Join-Path $stage "pc-control.ps1") -Force
    Copy-Item -Path (Join-Path $SourceDir "press-no-admin.ps1") -Destination (Join-Path $stage "press-no-admin.ps1") -Force
    Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList @(
        "-NoProfile", "-ExecutionPolicy", "Bypass",
        "-File", "`"$(Join-Path $stage 'install-admin-remote.ps1')`"",
        "-SourceDir", "`"$stage`"", "-Prefix", $Prefix)
    exit
}

$dir = Join-Path $env:ProgramFiles "VSCodeRemote"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$agentPs1 = Join-Path $dir "pc-agent.ps1"
$pressNoPs1 = Join-Path $dir "press-no.ps1"
Copy-Item -Path (Join-Path $SourceDir "pc-control.ps1") -Destination $agentPs1 -Force
Copy-Item -Path (Join-Path $SourceDir "press-no-admin.ps1") -Destination $pressNoPs1 -Force

$user = "$env:USERDOMAIN\$env:USERNAME"
# Interactive logon: tasks must run in my desktop session to reach my windows
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest

$agentAction = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$agentPs1`" -Cmd agent"
$agentSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
$agentTrigger = New-ScheduledTaskTrigger -AtLogOn -User $user
Register-ScheduledTask -TaskName "$Prefix-InputAgent" -Action $agentAction -Principal $principal `
    -Settings $agentSettings -Trigger $agentTrigger -Force | Out-Null

$noAction = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$pressNoPs1`""
$noSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName "$Prefix-PressNo" -Action $noAction -Principal $principal `
    -Settings $noSettings -Force | Out-Null

# Restart the helper so it runs the script just copied
foreach ($name in "$Prefix-InputAgent", "$OldPrefix-InputAgent") { Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -like '*pc-agent.ps1*-Cmd agent*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1
Start-ScheduledTask -TaskName "$Prefix-InputAgent"

# Remove the tasks under the other name only after the new helper is really listening
$ready = $false
for ($i = 0; $i -lt 40 -and -not $ready; $i++) {
    Start-Sleep -Milliseconds 250
    $ready = [bool](Get-NetTCPConnection -LocalPort 7789 -State Listen -ErrorAction SilentlyContinue)
}
if ($ready) {
    foreach ($name in "$OldPrefix-InputAgent", "$OldPrefix-PressNo") { Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue }
    Write-Host "$Prefix-InputAgent and $Prefix-PressNo registered in $dir"
} else {
    Write-Host "The new helper did not start. The previous tasks were kept."
}
Start-Sleep -Seconds 2
