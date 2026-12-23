param([switch]$WithTaskFallback)

$ErrorActionPreference = 'Stop'
if (-not ('RemoteAhnLabDialog' -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class RemoteAhnLabDialog {
    private delegate bool EnumerateWindow(IntPtr window, IntPtr unused);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumerateWindow callback, IntPtr unused);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr window, EnumerateWindow callback, IntPtr unused);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32.dll")] private static extern IntPtr GetParent(IntPtr window);
    [DllImport("user32.dll")] private static extern int GetDlgCtrlID(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder text, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wParam, StringBuilder text, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);

    private static string ClassName(IntPtr window) {
        var text = new StringBuilder(256);
        GetClassName(window, text, text.Capacity);
        return text.ToString();
    }

    public static IntPtr[] Find() {
        var windows = new List<IntPtr>();
        EnumWindows((window, unused) => {
            if (!IsWindowVisible(window) || ClassName(window) != "#32770") return true;
            var title = new StringBuilder(512);
            GetWindowText(window, title, title.Capacity);
            if (title.ToString().TrimStart().StartsWith("AhnLab", StringComparison.OrdinalIgnoreCase)) {
                windows.Add(window);
            }
            return true;
        }, IntPtr.Zero);
        return windows.ToArray();
    }

    public static bool PressNo(IntPtr dialog) {
        bool requested = false;
        EnumChildWindows(dialog, (button, unused) => {
            if (!IsWindowVisible(button) || !IsWindowEnabled(button) || ClassName(button) != "Button") return true;
            var text = new StringBuilder(128);
            IntPtr result;
            if (SendMessageTimeout(button, 0x000D, (IntPtr)text.Capacity, text, 0x0002, 200, out result) == IntPtr.Zero) return true;
            string label = text.ToString().Replace("&", "").Trim();
            if (!label.Equals("No", StringComparison.OrdinalIgnoreCase) &&
                !label.Equals("No(N)", StringComparison.OrdinalIgnoreCase) &&
                label != "\uC544\uB2C8\uC624" && label != "\uC544\uB2C8\uC624(N)") return true;
            requested = PostMessage(GetParent(button), 0x0111, (IntPtr)GetDlgCtrlID(button), button);
            return false;
        }, IntPtr.Zero);
        return requested;
    }
}
"@
}

$dialogs = [RemoteAhnLabDialog]::Find()
if ($dialogs.Count -eq 0) { return 'NO:none' }

$posted = $false
foreach ($dialog in $dialogs) {
    if ([RemoteAhnLabDialog]::PressNo($dialog)) { $posted = $true }
}

if ($posted) { Start-Sleep -Milliseconds 200 }
if ([RemoteAhnLabDialog]::Find().Count -eq 0) { return 'NO:done' }
if (-not $WithTaskFallback) { return 'NO:blocked' }

# The task name depends on which host was installed (see install-admin-remote.ps1).
$started = $false
foreach ($name in 'HerdrRemote-PressNo', 'VSCodeRemote-PressNo') {
    & schtasks.exe /run /tn $name 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { $started = $true; break }
}
if (-not $started) { return 'NO:setup' }
for ($i = 0; $i -lt 35; $i++) {
    Start-Sleep -Milliseconds 150
    if ([RemoteAhnLabDialog]::Find().Count -eq 0) { return 'NO:done' }
}
return 'NO:blocked'
