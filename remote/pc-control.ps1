param(
    [string]$Cmd = "capture",
    [string]$Mode = "mon1",
    [double]$RelX = 0.5,
    [double]$RelY = 0.5,
    [string]$ClickType = "left",
    [string]$KeyName = ""
)

# -Cmd serve keeps this process alive and reads one JSON command per stdin line,
# answering with exactly one stdout line each. Starting PowerShell and loading
# WinForms costs ~1s, so the remote server reuses this process for every tap.

Add-Type -AssemblyName System.Windows.Forms,System.Drawing

$winApi = @"
using System;
using System.Runtime.InteropServices;
public class WinMouse {
    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, int dwExtraInfo);
    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int x, int y);
    [StructLayout(LayoutKind.Sequential)] public struct PT { public int X; public int Y; }
    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out PT p);
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    public static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")]
    public static extern IntPtr FindWindow(string c, string t);
    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")]
    public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern short VkKeyScan(char ch);
    [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint code, uint type);
    [StructLayout(LayoutKind.Sequential)] struct KEYIN { public uint type; public uint pad; public ushort vk, scan; public uint flags, time; public IntPtr extra; public long rest; }
    [DllImport("user32.dll")] static extern uint SendInput(uint n, KEYIN[] i, int size);
    // Types characters as they are, whatever the Korean/English state (x64 INPUT is 40 bytes)
    public static void TypeUnicode(string text) {
        KEYIN[] k = new KEYIN[text.Length * 2];
        for (int i = 0; i < k.Length; i++) { k[i].type = 1; k[i].scan = text[i / 2]; k[i].flags = 4u | (i % 2 == 1 ? 2u : 0u); }
        if (k.Length > 0) SendInput((uint)k.Length, k, Marshal.SizeOf(typeof(KEYIN)));
    }
    public const uint KEYEVENTF_KEYUP = 0x0002;
    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    public const uint MOUSEEVENTF_WHEEL = 0x0800;
}
"@
Add-Type -TypeDefinition $winApi -ErrorAction SilentlyContinue

$menuApi = @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class WinMenu {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string c, string t);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr result);
    [DllImport("user32.dll")] static extern int GetMenuItemCount(IntPtr m);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetMenuString(IntPtr m, uint i, StringBuilder s, int max, uint flags);
    [DllImport("user32.dll")] static extern bool GetMenuItemRect(IntPtr h, IntPtr m, uint i, out RECT r);
    [DllImport("user32.dll")] static extern uint GetMenuState(IntPtr m, uint i, uint flags);
    // Handle of the classic popup menu on screen (zero when there is none)
    public static IntPtr Popup() {
        IntPtr h = IntPtr.Zero;
        while ((h = FindWindowEx(IntPtr.Zero, h, "#32768", null)) != IntPtr.Zero) {
            IntPtr m;
            if (IsWindowVisible(h) && SendMessageTimeout(h, 0x01E1, IntPtr.Zero, IntPtr.Zero, 2, 500, out m) != IntPtr.Zero && m != IntPtr.Zero) return m;
        }
        return IntPtr.Zero;
    }
    public static int IndexOf(IntPtr m, string label) {
        int n = GetMenuItemCount(m);
        for (int i = 0; i < n; i++) {
            StringBuilder s = new StringBuilder(260);
            GetMenuString(m, (uint)i, s, 260, 0x400);
            if (s.ToString().Replace("&", "") == label) return i;
        }
        return -1;
    }
    public static int[] Center(IntPtr m, int i) {
        RECT r;
        return GetMenuItemRect(IntPtr.Zero, m, (uint)i, out r) ? new int[] { (r.L + r.R) / 2, (r.T + r.B) / 2 } : null;
    }
    public static bool Highlighted(IntPtr m, int i) { uint s = GetMenuState(m, (uint)i, 0x400); return s != 0xFFFFFFFF && (s & 0x80) != 0; }
}
"@
Add-Type -TypeDefinition $menuApi -ErrorAction SilentlyContinue

function Get-TargetBox([string]$m) {
    # Re-read screens every call: a long-lived worker must notice monitor changes
    # Sort screens by X coordinate so Left is Monitor 1 and Right is Monitor 2
    $screens = @([System.Windows.Forms.Screen]::AllScreens | Sort-Object { $_.Bounds.X })
    $s0 = $screens[0].Bounds
    $s1 = if ($screens.Count -gt 1) { $screens[1].Bounds } else { $screens[0].Bounds }

    if ($m -eq "mon1") {
        return @{ X = $s0.X; Y = $s0.Y; W = $s0.Width; H = $s0.Height }
    } elseif ($m -eq "mon2") {
        return @{ X = $s1.X; Y = $s1.Y; W = $s1.Width; H = $s1.Height }
    } elseif ($m -eq "term1") {
        return @{
            X = [int]($s0.X + $s0.Width * 0.16)
            Y = [int]($s0.Y + $s0.Height * 0.44)
            W = [int]($s0.Width * 0.84)
            H = [int]($s0.Height * 0.52)
        }
    } elseif ($m -eq "term2") {
        return @{
            X = [int]($s1.X + $s1.Width * 0.16)
            Y = [int]($s1.Y + $s1.Height * 0.44)
            W = [int]($s1.Width * 0.84)
            H = [int]($s1.Height * 0.52)
        }
    } else {
        return @{ X = $s0.X; Y = $s0.Y; W = $s0.Width; H = $s0.Height }
    }
}

function Invoke-Capture([string]$m) {
    $box = Get-TargetBox $m
    $bmp = New-Object System.Drawing.Bitmap $box.W, $box.H
    $g = $null
    $ms = $null
    try {
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $srcPt = New-Object System.Drawing.Point($box.X, $box.Y)
        $dstPt = [System.Drawing.Point]::Empty
        $sz = New-Object System.Drawing.Size($box.W, $box.H)
        $g.CopyFromScreen($srcPt, $dstPt, $sz)

        # Draw the mouse cursor as an iOS-style blue dot with a white ring so it shows on iPhone
        $cur = [System.Windows.Forms.Cursor]::Position
        $cx = $cur.X - $box.X
        $cy = $cur.Y - $box.Y
        if ($cx -ge 0 -and $cx -le $box.W -and $cy -ge 0 -and $cy -le $box.H) {
            $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
            $halo = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(70, 10, 132, 255))
            $ring = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
            $core = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 10, 132, 255))
            try {
                $g.FillEllipse($halo, $cx - 16, $cy - 16, 32, 32)
                $g.FillEllipse($ring, $cx - 9, $cy - 9, 18, 18)
                $g.FillEllipse($core, $cx - 6, $cy - 6, 12, 12)
            } finally {
                $halo.Dispose()
                $ring.Dispose()
                $core.Dispose()
            }
        }

        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Jpeg)
        return [Convert]::ToBase64String($ms.ToArray())
    } finally {
        if ($ms) { $ms.Dispose() }
        if ($g) { $g.Dispose() }
        $bmp.Dispose()
    }
}

function Get-ForegroundProcName {
    $fgPid = [uint32]0
    [void][WinMouse]::GetWindowThreadProcessId([WinMouse]::GetForegroundWindow(), [ref]$fgPid)
    $p = Get-Process -Id $fgPid -ErrorAction SilentlyContinue
    if ($p) { return $p.ProcessName } else { return "?" }
}

function Move-CursorChecked([int]$x, [int]$y) {
    [WinMouse]::SetCursorPos($x, $y) | Out-Null
    Start-Sleep -Milliseconds 30
    $pt = New-Object WinMouse+PT
    [void][WinMouse]::GetCursorPos([ref]$pt)
    return ([Math]::Abs($pt.X - $x) -le 2 -and [Math]::Abs($pt.Y - $y) -le 2)
}

function Invoke-FocusRescue {
    try { [void](Invoke-GrabFocus) } catch {}
}

function Invoke-GrabFocus {
    $f = New-Object System.Windows.Forms.Form
    try {
        $f.FormBorderStyle = 'None'; $f.ShowInTaskbar = $false; $f.Opacity = 0.01; $f.TopMost = $true
        $f.StartPosition = 'Manual'
        $f.Location = New-Object System.Drawing.Point(0, 0)
        $f.Size = New-Object System.Drawing.Size(2, 2)
        $f.Add_Shown({
            $f.Activate()
            $codeWin = (Get-Process Code -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle
            # 상대 창이 포커스를 받은 것을 확인하고 닫는다. 먼저 닫으면 맨 앞이 비고, 관리자 권한 쪽이 자리를 쥔 채 일반 입력이 막힌다.
            foreach ($target in @($codeWin, [WinMouse]::FindWindow("Shell_TrayWnd", $null))) {
                if (-not $target -or $target -eq [IntPtr]::Zero) { continue }
                [void][WinMouse]::SetForegroundWindow($target)
                for ($i = 0; $i -lt 15 -and [WinMouse]::GetForegroundWindow() -ne $target; $i++) { Start-Sleep -Milliseconds 20 }
                if ([WinMouse]::GetForegroundWindow() -eq $target) { break }
            }
            $f.Close()
        })
        [void]$f.ShowDialog()
        return "FOCUS:$(Get-ForegroundProcName)"
    } finally {
        $f.Dispose()
    }
}

function Invoke-Click([string]$m, [double]$rx, [double]$ry, [string]$type) {
    $box = Get-TargetBox $m
    # Use 0.0/1.0, not 0/1: with an int literal PowerShell picks Math.Min(int,int)
    # and rounds 0.5 down to 0, which sent every tap to the screen edge
    $rx = [Math]::Max([double]0.0, [Math]::Min([double]1.0, $rx))
    $ry = [Math]::Max([double]0.0, [Math]::Min([double]1.0, $ry))
    $targetX = [int]($box.X + ($rx * ($box.W - 1)))
    $targetY = [int]($box.Y + ($ry * ($box.H - 1)))
    if (-not (Move-CursorChecked $targetX $targetY)) {
        $blocker = Get-ForegroundProcName
        Invoke-FocusRescue
        if (-not (Move-CursorChecked $targetX $targetY)) { return "BLOCKED:$blocker" }
    }
    Start-Sleep -Milliseconds 10

    if ($type -eq "right") {
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, 0)
        Start-Sleep -Milliseconds 30
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_RIGHTUP, 0, 0, 0, 0)
    } elseif ($type -eq "double") {
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
        Start-Sleep -Milliseconds 20
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
        Start-Sleep -Milliseconds 70
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
        Start-Sleep -Milliseconds 20
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
    } elseif ($type -eq "shift") {
        [WinMouse]::keybd_event(0x10, 0, 0, [UIntPtr]::Zero) # VK_SHIFT down
        Start-Sleep -Milliseconds 20
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
        Start-Sleep -Milliseconds 30
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
        Start-Sleep -Milliseconds 20
        [WinMouse]::keybd_event(0x10, 0, [WinMouse]::KEYEVENTF_KEYUP, [UIntPtr]::Zero) # VK_SHIFT up
        Start-Sleep -Milliseconds 50
        [void](Invoke-CtrlKey 0x43 "C")
    } else {
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
        Start-Sleep -Milliseconds 30
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
    }
    return "CLICKED:$targetX,$targetY"
}

# 누른 자리에 Shift+우클릭을 하고, 열린 메뉴에서 '아이폰·노트북으로 옮기기'를 고른다.
# 다른 항목을 잘못 누르지 않도록 그 항목이 실제로 강조된 것을 확인한 뒤에만 클릭한다.
function Invoke-SendItem([string]$m, [double]$rx, [double]$ry) {
    $box = Get-TargetBox $m
    $x = [int]($box.X + ([Math]::Max([double]0.0, [Math]::Min([double]1.0, $rx)) * ($box.W - 1)))
    $y = [int]($box.Y + ([Math]::Max([double]0.0, [Math]::Min([double]1.0, $ry)) * ($box.H - 1)))
    if (-not (Move-CursorChecked $x $y)) { return "BLOCKED:$(Get-ForegroundProcName)" }
    $menu = [IntPtr]::Zero
    [WinMouse]::keybd_event(0x10, 0, 0, [UIntPtr]::Zero) # VK_SHIFT down
    try {
        Start-Sleep -Milliseconds 30
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, 0)
        Start-Sleep -Milliseconds 30
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_RIGHTUP, 0, 0, 0, 0)
        # 탐색기가 메뉴를 만들 때 Shift 상태를 보므로 메뉴가 뜰 때까지 누르고 있는다
        for ($i = 0; $i -lt 60 -and $menu -eq [IntPtr]::Zero; $i++) { Start-Sleep -Milliseconds 50; $menu = [WinMenu]::Popup() }
    } finally {
        [WinMouse]::keybd_event(0x10, 0, [WinMouse]::KEYEVENTF_KEYUP, [UIntPtr]::Zero) # VK_SHIFT up
    }
    if ($menu -eq [IntPtr]::Zero) { return "NOMENU" }
    Start-Sleep -Milliseconds 80
    $index = [WinMenu]::IndexOf($menu, "아이폰·노트북으로 옮기기")
    if ($index -lt 0) {
        # 파일이 아닌 곳을 누른 것이므로 열린 메뉴를 닫는다
        [WinMouse]::keybd_event(0x1B, 0, 0, [UIntPtr]::Zero)
        [WinMouse]::keybd_event(0x1B, 0, [WinMouse]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)
        return "NOITEM"
    }
    $at = [WinMenu]::Center($menu, $index)
    if ($null -eq $at -or -not (Move-CursorChecked $at[0] $at[1])) { return "MENUOPEN" }
    for ($i = 0; $i -lt 10 -and -not [WinMenu]::Highlighted($menu, $index); $i++) {
        [WinMouse]::mouse_event(0x0001, 1, 0, 0, 0) # 메뉴가 커서를 알아채게 1픽셀 움직인다
        Start-Sleep -Milliseconds 40
    }
    if (-not [WinMenu]::Highlighted($menu, $index)) { return "MENUOPEN" }
    [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
    Start-Sleep -Milliseconds 30
    [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
    return "SENT:$x,$y"
}

function Invoke-Drag([string]$m, [double]$rx1, [double]$ry1, [string]$endSpec, [bool]$copy) {
    $box = Get-TargetBox $m
    $parts = ($endSpec -split ",")
    $rx2 = if ($parts.Count -ge 1) { [double]$parts[0] } else { $rx1 }
    $ry2 = if ($parts.Count -ge 2) { [double]$parts[1] } else { $ry1 }
    $rx1 = [Math]::Max([double]0.0, [Math]::Min([double]1.0, $rx1))
    $ry1 = [Math]::Max([double]0.0, [Math]::Min([double]1.0, $ry1))
    $rx2 = [Math]::Max([double]0.0, [Math]::Min([double]1.0, $rx2))
    $ry2 = [Math]::Max([double]0.0, [Math]::Min([double]1.0, $ry2))
    $x1 = [int]($box.X + ($rx1 * ($box.W - 1)))
    $y1 = [int]($box.Y + ($ry1 * ($box.H - 1)))
    $x2 = [int]($box.X + ($rx2 * ($box.W - 1)))
    $y2 = [int]($box.Y + ($ry2 * ($box.H - 1)))

    if (-not (Move-CursorChecked $x1 $y1)) {
        $blocker = Get-ForegroundProcName
        Invoke-FocusRescue
        if (-not (Move-CursorChecked $x1 $y1)) { return "BLOCKED:$blocker" }
    }
    Start-Sleep -Milliseconds 20
    [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
    try {
        Start-Sleep -Milliseconds 35
        $steps = 8
        for ($i = 1; $i -le $steps; $i++) {
            $cx = [int]($x1 + (($x2 - $x1) * $i / $steps))
            $cy = [int]($y1 + (($y2 - $y1) * $i / $steps))
            [void][WinMouse]::SetCursorPos($cx, $cy)
            Start-Sleep -Milliseconds 14
        }
        Start-Sleep -Milliseconds 25
    } finally {
        [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
    }
    if ($copy) {
        Start-Sleep -Milliseconds 60
        [void](Invoke-CtrlKey 0x43 "C")
    }
    return "DRAGGED:$x1,$y1->$x2,$y2"
}

function Invoke-CloseWindows {
    $winEnum = @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class WinClose {
    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int idx);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);

    public class Item { public IntPtr Handle; public uint Pid; public string Cls; }

    // Same windows the taskbar shows: visible, titled, unowned, not tool windows, not cloaked
    public static List<Item> TopWindows() {
        var list = new List<Item>();
        EnumWindows((h, l) => {
            if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true;
            if (GetWindow(h, 4) != IntPtr.Zero) return true;            // GW_OWNER
            if ((GetWindowLong(h, -20) & 0x80) != 0) return true;       // WS_EX_TOOLWINDOW
            int cloaked;
            if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
            var sb = new StringBuilder(256);
            GetClassName(h, sb, 256);
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            list.Add(new Item { Handle = h, Pid = pid, Cls = sb.ToString() });
            return true;
        }, IntPtr.Zero);
        return list;
    }
}
"@
    Add-Type -TypeDefinition $winEnum -ErrorAction SilentlyContinue

    # VS Code(원격 서버 호스트)와 함께 상시 실행되는 Herdr·Tailscale은 닫지 않는다
    $keep = @('Code', 'herdr-app', 'herdr-core', 'tailscale-ipn', 'ShellExperienceHost',
              'StartMenuExperienceHost', 'SearchHost', 'SearchApp', 'TextInputHost', 'LockApp')
    $closed = 0
    foreach ($w in [WinClose]::TopWindows()) {
        $proc = Get-Process -Id $w.Pid -ErrorAction SilentlyContinue
        if (-not $proc -or $keep -contains $proc.ProcessName) { continue }
        # explorer owns the desktop and taskbar too; close only its folder windows
        if ($proc.ProcessName -eq 'explorer' -and $w.Cls -ne 'CabinetWClass') { continue }
        # WM_CLOSE = clicking the X button, so apps can still ask to save
        if ([WinClose]::PostMessage($w.Handle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)) { $closed++ }
    }
    return "CLOSED:$closed"
}

function Invoke-PressNo {
    & (Join-Path $PSScriptRoot 'press-no-admin.ps1') -WithTaskFallback
}

# 입력이 막혀 있는지: 커서를 지금 자리로 옮겨 본다 (화면은 그대로이고, 막혀 있으면 실패한다)
function Test-InputAllowed {
    $pt = New-Object WinMouse+PT
    [void][WinMouse]::GetCursorPos([ref]$pt)
    return [WinMouse]::SetCursorPos($pt.X, $pt.Y)
}

# '클릭 잠금 해제' 버튼. 먼저 포커스만 되찾아 보고, 은행 보안 프로그램(TEWeb)이 계속 막고 있을 때만 그것을 종료한다.
# 종료는 사용자가 버튼을 눌렀을 때, 관리자 도우미에서만 한다. 자동으로 부르지 않는다.
function Invoke-UnlockClick {
    $focus = Invoke-GrabFocus
    if ($focus -in @('FOCUS:Code', 'FOCUS:explorer') -and (Test-InputAllowed)) { return 'UNLOCKED:0' }
    if ($script:Cmd -ne 'agent') { return 'UNLOCKED:blocked' }
    if ([WinMouse]::GetForegroundWindow() -ne [IntPtr]::Zero -and (Test-InputAllowed)) { return 'UNLOCKED:0' }
    if ((Get-ForegroundProcName) -notin @('TEWeb', 'TEWeb64', 'TEWebP', 'TEWebP64')) { return 'UNLOCKED:other' }
    Stop-Process -Name TEWebP, TEWebP64, TEWeb, TEWeb64 -Force -ErrorAction SilentlyContinue
    for ($i = 0; $i -lt 12; $i++) {
        Start-Sleep -Milliseconds 120
        if (Test-InputAllowed) { return 'UNLOCKED:closed' }
    }
    [void](Invoke-GrabFocus)
    if (Test-InputAllowed) { return 'UNLOCKED:closed' }
    return 'UNLOCKED:refused'
}

# 직접 조작의 한 줄 명령 (live-control.ps1과 같은 형식). 일반 권한 입력이 막혔을 때 관리자 도우미가 대신 한다.
$script:LiveKeys = @{}
$script:LiveButtons = @{}
$script:LiveAt = [DateTime]::UtcNow
function Clear-LiveInput {
    $up = @(4, 0x10, 0x40)
    foreach ($b in @($script:LiveButtons.Keys)) { [WinMouse]::mouse_event($up[$b], 0, 0, 0, 0) }
    foreach ($k in @($script:LiveKeys.Keys)) { Send-LiveKey ($k -band 0xFF) ($k -shr 8) $false }
    $script:LiveButtons.Clear(); $script:LiveKeys.Clear()
}
function Send-LiveKey([int]$vk, [int]$ext, [bool]$down) {
    $flags = [uint32]$(if ($ext) { 1 } else { 0 })
    if (-not $down) { $flags = $flags -bor 2 }
    [WinMouse]::keybd_event([byte]$vk, [byte][WinMouse]::MapVirtualKey([uint32]$vk, 0), $flags, [UIntPtr]::Zero)
}
function Invoke-LiveLine([string]$m, [string]$line) {
    $p = $line.Split(' ')
    $script:LiveAt = [DateTime]::UtcNow
    switch ($p[0]) {
        "h" { if (-not (Test-InputAllowed)) { return "LIVE:blocked" } }
        "x" { Clear-LiveInput }
        "m" {
            $box = Get-TargetBox $m
            if (-not [WinMouse]::SetCursorPos([int]($box.X + [double]$p[1] / 65535 * ($box.W - 1)), [int]($box.Y + [double]$p[2] / 65535 * ($box.H - 1)))) { return "LIVE:blocked" }
        }
        "r" {
            $box = Get-TargetBox $m
            $pt = New-Object WinMouse+PT
            [void][WinMouse]::GetCursorPos([ref]$pt)
            $x = [Math]::Max($box.X, [Math]::Min($box.X + $box.W - 1, $pt.X + [int]$p[1]))
            $y = [Math]::Max($box.Y, [Math]::Min($box.Y + $box.H - 1, $pt.Y + [int]$p[2]))
            if (-not [WinMouse]::SetCursorPos($x, $y)) { return "LIVE:blocked" }
        }
        "b" {
            $b = [int]$p[1]; $on = $p[2] -eq "1"
            if ($on -and -not (Test-InputAllowed)) { return "LIVE:blocked" }
            $flag = $(if ($on) { @(2, 8, 0x20) } else { @(4, 0x10, 0x40) })[$b]
            [WinMouse]::mouse_event($flag, 0, 0, 0, 0)
            if ($on) { $script:LiveButtons[$b] = 1 } else { $script:LiveButtons.Remove($b) }
        }
        "w" {
            if ($p[2] -ne "0") { [WinMouse]::mouse_event(0x800, 0, 0, [int]$p[2], 0) }
            if ($p[1] -ne "0") { [WinMouse]::mouse_event(0x1000, 0, 0, [int]$p[1], 0) }
        }
        "k" {
            $id = [int]$p[1] -bor ([int]$p[2] -shl 8)
            Send-LiveKey ([int]$p[1]) ([int]$p[2]) ($p[3] -eq "1")
            if ($p[3] -eq "1") { $script:LiveKeys[$id] = 1 } else { $script:LiveKeys.Remove($id) }
        }
        "t" { [WinMouse]::TypeUnicode([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p[1]))) }
        default { return "LIVE:unknown" }
    }
    return "LIVE:ok"
}

# Win 키 조합 (SendKeys는 Win 키를 못 보내므로 keybd_event 사용)
# showdesktop = Win+D (모든 창 최소화 / 다시 누르면 복원)
function Invoke-WinKey([string]$name) {
    $map = @{ "showdesktop" = 0x44; "minimizeall" = 0x4D; "peek" = 0xBC }
    if (-not $map.ContainsKey($name)) { return "WINKEY:unknown" }
    $vk = [byte]$map[$name]
    [WinMouse]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero)          # LWin down
    Start-Sleep -Milliseconds 30
    [WinMouse]::keybd_event($vk, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 30
    [WinMouse]::keybd_event($vk, 0, [WinMouse]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)
    [WinMouse]::keybd_event(0x5B, 0, [WinMouse]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)  # LWin up
    return "WINKEY:$name"
}

# 비밀번호 칸(카카오톡 등)은 Ctrl+V 붙여넣기와 SendKeys의 +/^(특수문자)를 막거나 삼키므로
# 한 글자씩 실제 하드웨어 가상 키코드(VkKeyScan + keybd_event)로 타이핑한다.
function Invoke-TypeText([string]$raw) {
    $enter = $true
    if ($raw.StartsWith("0:")) { $enter = $false; $text = $raw.Substring(2) }
    elseif ($raw.StartsWith("1:")) { $enter = $true; $text = $raw.Substring(2) }
    else { $text = $raw }

    foreach ($ch in $text.ToCharArray()) {
        $vkScan = [WinMouse]::VkKeyScan($ch)
        if ($vkScan -ne -1) {
            $vk = [byte]($vkScan -band 0xFF)
            $shift = ($vkScan -band 0x100) -ne 0
            if ($shift) {
                [WinMouse]::keybd_event(0x10, 0, 0, [UIntPtr]::Zero) # VK_SHIFT down
                Start-Sleep -Milliseconds 10
            }
            [WinMouse]::keybd_event($vk, 0, 0, [UIntPtr]::Zero)
            Start-Sleep -Milliseconds 15
            [WinMouse]::keybd_event($vk, 0, [WinMouse]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)
            if ($shift) {
                Start-Sleep -Milliseconds 10
                [WinMouse]::keybd_event(0x10, 0, [WinMouse]::KEYEVENTF_KEYUP, [UIntPtr]::Zero) # VK_SHIFT up
            }
            Start-Sleep -Milliseconds 15
        } else {
            # 한글·이모지는 글자 그대로 넣는다 (예전에는 글자마다 클립보드를 덮어썼다)
            [WinMouse]::TypeUnicode([string]$ch)
            Start-Sleep -Milliseconds 15
        }
    }
    if ($enter) {
        Start-Sleep -Milliseconds 25
        [WinMouse]::keybd_event(0x0D, 0, 0, [UIntPtr]::Zero) # VK_RETURN down
        Start-Sleep -Milliseconds 20
        [WinMouse]::keybd_event(0x0D, 0, [WinMouse]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)
    }
    return "TYPED:$($text.Length)"
}

function Invoke-CtrlKey([byte]$vk, [string]$label) {
    [WinMouse]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero) # VK_CONTROL down
    Start-Sleep -Milliseconds 15
    [WinMouse]::keybd_event($vk, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 20
    [WinMouse]::keybd_event($vk, 0, [WinMouse]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 10
    [WinMouse]::keybd_event(0x11, 0, [WinMouse]::KEYEVENTF_KEYUP, [UIntPtr]::Zero) # VK_CONTROL up
    return "CTRL:$label"
}

function Invoke-SingleKey([byte]$vk, [string]$label) {
    [WinMouse]::keybd_event($vk, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 15
    [WinMouse]::keybd_event($vk, 0, [WinMouse]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)
    return "KEY:$label"
}

function Invoke-PcCommand([string]$c, [string]$m, [double]$rx, [double]$ry, [string]$type, [string]$key) {
    switch ($c) {
        "capture" { return Invoke-Capture $m }
        "click" { return Invoke-Click $m $rx $ry $type }
        "senditem" { return Invoke-SendItem $m $rx $ry }
        "drag" { return Invoke-Drag $m $rx $ry $key $true }
        "dragonly" { return Invoke-Drag $m $rx $ry $key $false }
        "wheel" {
            $delta = if ($type -eq "up") { 360 } else { -360 }
            [WinMouse]::mouse_event([WinMouse]::MOUSEEVENTF_WHEEL, 0, 0, $delta, 0)
            return "WHEELED:$delta"
        }
        "sendkey" {
            switch ($key) {
                "^a" { return Invoke-CtrlKey 0x41 "A" }
                "^c" { return Invoke-CtrlKey 0x43 "C" }
                "^x" { return Invoke-CtrlKey 0x58 "X" }
                "^v" { return Invoke-CtrlKey 0x56 "V" }
                "^z" { return Invoke-CtrlKey 0x5A "Z" }
                "{BACKSPACE}" { return Invoke-SingleKey 0x08 "BACKSPACE" }
                "{DELETE}" { return Invoke-SingleKey 0x2E "DELETE" }
                "{ENTER}" { return Invoke-SingleKey 0x0D "ENTER" }
                "{ESC}" { return Invoke-SingleKey 0x1B "ESC" }
                "{TAB}" { return Invoke-SingleKey 0x09 "TAB" }
                "{F1}" { return Invoke-SingleKey 0x70 "F1" }
                "^v{ENTER}" {
                    try {
                        $clip = (Get-Clipboard -Raw) -replace "[\r\n]+$", ""
                        if ($clip -and $clip.Length -le 120) {
                            return Invoke-TypeText ("1:" + $clip)
                        }
                    } catch {}
                }
            }
            try { [System.Windows.Forms.SendKeys]::SendWait($key) } catch {}
            return "KEY:$key"
        }
        "typetext" { return Invoke-TypeText $key }
        "closewindows" { return Invoke-CloseWindows }
        "pressno" { return Invoke-PressNo }
        "grabfocus" { return Invoke-GrabFocus }
        "unlockclick" { return Invoke-UnlockClick }
        "winkey" { return Invoke-WinKey $key }
        "live" { return Invoke-LiveLine $m $key }
        "clipversion" {
            # 클립보드가 늦게 바뀌는 앱은 잠시 기다리고, 지연 렌더링은 한 번 요청한다.
            if ($key) {
                for ($i = 0; $i -lt 20; $i++) {
                    Start-Sleep -Milliseconds 40
                    if ("SEQ:$([WinMouse]::GetClipboardSequenceNumber())" -ne $key) { break }
                    if ($i -eq 2) { Get-Clipboard -Raw -ErrorAction SilentlyContinue | Out-Null }
                }
            }
            return "SEQ:$([WinMouse]::GetClipboardSequenceNumber())"
        }
        "clipget" {
            $text = Get-Clipboard -Raw -ErrorAction Stop
            return "CLIP:" + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$text))
        }
        "clipset" {
            Set-Clipboard -ErrorAction Stop -Value ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($key)))
            return "CLIPSET"
        }
        "inputcheck" { return $(if (Test-InputAllowed) { "INPUT:ok" } else { "INPUT:blocked" }) }
        "ping" {
            if ($key -eq "dragonly") { return "PONG_DRAGONLY" }
            return "PONG"
        }
    }
    return ""
}

# -Cmd agent: ELEVATED input helper, started at logon by the "HerdrRemote-InputAgent" task (VSCodeRemote-InputAgent without Herdr).
# Windows (UIPI) drops clicks/keys sent from a normal-rights process into admin windows,
# so the remote server hands mouse/keyboard commands to this helper instead.
# Listens on 127.0.0.1 only, requires the token written to ProgramData, and accepts
# input commands only (click, wheel, sendkey, ping) - nothing that runs programs.
if ($Cmd -eq "agent") {
    $agentDir = Join-Path $env:ProgramData "VSCodeRemote"
    New-Item -ItemType Directory -Force -Path $agentDir | Out-Null
    $tokenPath = Join-Path $agentDir "agent.token"
    $token = ""
    if (Test-Path $tokenPath) {
        try { $token = ([IO.File]::ReadAllText($tokenPath)).Trim() } catch {}
    }
    if (-not $token -or $token.Length -lt 16) {
        $bytes = New-Object byte[] 24
        [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
        $token = [Convert]::ToBase64String($bytes) -replace "[^A-Za-z0-9]", ""
        [IO.File]::WriteAllText($tokenPath, $token)
    }
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 7789)
    try { $listener.Start() } catch { exit }   # already running
    $utf8 = New-Object System.Text.UTF8Encoding $false
    $allowed = @("click", "drag", "dragonly", "wheel", "sendkey", "typetext", "unlockclick", "winkey", "live", "ping")
    while ($true) {
        $client = $listener.AcceptTcpClient()
        $stream = $null
        $reader = $null
        $writer = $null
        try {
            $stream = $client.GetStream()
            $stream.ReadTimeout = 1500
            $reader = New-Object System.IO.StreamReader($stream, $utf8)
            $writer = New-Object System.IO.StreamWriter($stream, $utf8)
            $writer.AutoFlush = $true
            if ($reader.ReadLine() -ne $token) { continue }
            $writer.WriteLine("READY")
            $stream.ReadTimeout = -1
            while ($true) {
                if ($listener.Pending()) { break }
                # 직접 조작 신호가 끊기면 누르고 있던 키와 단추를 뗀다
                if (($script:LiveKeys.Count -or $script:LiveButtons.Count) -and ([DateTime]::UtcNow - $script:LiveAt).TotalSeconds -gt 3) { Clear-LiveInput }
                if (-not $stream.DataAvailable) {
                    # OS 커널 수준으로 최대 100ms 대기: 유휴 CPU 점유를 줄이면서 데이터 도착 시 즉시 깨어난다
                    if ($client.Client.Poll(100000, [System.Net.Sockets.SelectMode]::SelectRead)) {
                        if ($client.Client.Available -eq 0) { break }
                    } else {
                        continue
                    }
                }
                $line = $reader.ReadLine()
                if ($null -eq $line) { break }
                $out = ""
                try {
                    $r = $line | ConvertFrom-Json
                    if ($allowed -contains "$($r.cmd)") {
                        $rx = if ($null -ne $r.relX) { [double]$r.relX } else { 0.5 }
                        $ry = if ($null -ne $r.relY) { [double]$r.relY } else { 0.5 }
                        $out = Invoke-PcCommand "$($r.cmd)" "$($r.mode)" $rx $ry "$($r.clickType)" "$($r.key)"
                    }
                } catch { $out = "" }
                $writer.WriteLine((@($out) -join " ") -replace "[\r\n]", "")
            }
        } catch {
        } finally {
            Clear-LiveInput
            if ($writer) { try { $writer.Dispose() } catch {} }
            if ($reader) { try { $reader.Dispose() } catch {} }
            if ($stream) { try { $stream.Dispose() } catch {} }
            $client.Close()
        }
    }
}

if ($Cmd -eq "serve") {
    [Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
    [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
    [Console]::Out.WriteLine("READY")
    while ($true) {
        $line = [Console]::In.ReadLine()
        if ($null -eq $line) { break }
        if (-not $line.Trim()) { continue }
        $out = ""
        try {
            $r = $line | ConvertFrom-Json
            $rx = if ($null -ne $r.relX) { [double]$r.relX } else { 0.5 }
            $ry = if ($null -ne $r.relY) { [double]$r.relY } else { 0.5 }
            $out = Invoke-PcCommand "$($r.cmd)" "$($r.mode)" $rx $ry "$($r.clickType)" "$($r.key)"
        } catch {
            $out = ""
        }
        # Exactly one line per command: the server matches answers to requests by order
        [Console]::Out.WriteLine((@($out) -join " ") -replace "[\r\n]", "")
    }
    exit
}

Invoke-PcCommand $Cmd $Mode $RelX $RelY $ClickType $KeyName
