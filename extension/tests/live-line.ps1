# 관리자 도우미의 직접 조작 명령이 만드는 신호를 가짜 장치로 센다. 실제 마우스와 키는 움직이지 않는다.
param([string]$File)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type @"
using System; using System.Collections.Generic;
public class WinMouse {
    public struct PT { public int X, Y; }
    public static List<string> Log = new List<string>();
    public static int CX = 100, CY = 100;
    public static void mouse_event(uint f, int x, int y, int d, int e) { Log.Add("mouse " + f + " " + d); }
    public static void keybd_event(byte v, byte s, uint f, UIntPtr e) { Log.Add("key " + v + " " + f); }
    public static uint MapVirtualKey(uint c, uint t) { return 0; }
    public static bool GetCursorPos(out PT p) { p = new PT(); p.X = CX; p.Y = CY; return true; }
    public static bool SetCursorPos(int x, int y) { if (x != CX || y != CY) Log.Add("move " + x + "," + y); CX = x; CY = y; return true; }
    public static void TypeUnicode(string t) { Log.Add("type " + t); }
}
"@
$ast = [Management.Automation.Language.Parser]::ParseFile($File, [ref]$null, [ref]$null)
foreach ($name in 'Test-InputAllowed', 'Clear-LiveInput', 'Send-LiveKey', 'Invoke-LiveLine') {
    $f = $ast.Find({ param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name }, $true)
    . ([scriptblock]::Create($f.Extent.Text))
}
function Get-TargetBox { @{ X = 0; Y = 0; W = 1001; H = 501 } }
$script:LiveKeys = @{}; $script:LiveButtons = @{}
foreach ($line in 'm 65535 65535', 'r 50 -100', 'b 0 1', 'b 0 0', 'b 1 1', 'b 1 0', 'w 0 -240', 'k 162 0 1', 'k 37 1 1', 'b 0 1', 'x') {
    [WinMouse]::Log.Clear(); $r = Invoke-LiveLine 'mon1' $line
    "$line => $r | $([WinMouse]::Log -join ', ')"
}
