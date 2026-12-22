# '직접 조작' 일꾼. 화면에서 바뀐 부분만 이어 보내고, 마우스·키 입력을 바로 넣는다. (live-control.js가 띄운다)
# 표준 입력: 한 줄에 명령 하나 / 표준 출력: [길이 4바이트][내용] 이진 묶음
# 입력이 3초 끊기거나 표준 입력이 닫히면 누르고 있던 키와 마우스 단추를 모두 뗀다.
$ErrorActionPreference = 'Stop'
$source = @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Security;
using System.Text;
using System.Threading;

[SuppressUnmanagedCodeSecurity]
public static class LiveControl {
    [StructLayout(LayoutKind.Sequential)] public struct PT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public int data; public uint flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
    delegate bool MonitorProc(IntPtr m, IntPtr dc, ref RECT r, IntPtr p);

    [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out PT p);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorProc f, IntPtr p);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint f, bool i, uint a);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr d);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int i, StringBuilder s, int n, out int need);
    [DllImport("msvcrt.dll", CallingConvention = CallingConvention.Cdecl)] static extern int memcmp(IntPtr a, IntPtr b, UIntPtr n);

    static readonly object outLock = new object(), inputLock = new object(), stateLock = new object();
    static Stream stdout;
    static volatile bool running = true;
    static int inflight = 0, monitor = 0;
    static bool reset = true;
    static DateTime lastInput = DateTime.UtcNow, lastBlocked = DateTime.MinValue;
    static readonly AutoResetEvent wake = new AutoResetEvent(false);
    static readonly HashSet<int> keys = new HashSet<int>();
    static readonly HashSet<int> buttons = new HashSet<int>();
    static Rectangle box;

    static void Send(byte[] payload, int length) {
        lock (outLock) {
            stdout.Write(BitConverter.GetBytes(length), 0, 4);
            stdout.Write(payload, 0, length);
            stdout.Flush();
        }
    }
    static void Status(string json) {
        byte[] text = Encoding.UTF8.GetBytes("\u0002" + json);
        Send(text, text.Length);
    }

    // Left to right, the same order as the existing monitor 1 / monitor 2
    static List<Rectangle> Monitors() {
        List<Rectangle> list = new List<Rectangle>();
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr m, IntPtr dc, ref RECT r, IntPtr p) {
            list.Add(Rectangle.FromLTRB(r.L, r.T, r.R, r.B)); return true;
        }, IntPtr.Zero);
        list.Sort(delegate(Rectangle a, Rectangle b) { return a.X != b.X ? a.X.CompareTo(b.X) : a.Y.CompareTo(b.Y); });
        return list;
    }

    // The lock screen and UAC prompt live on another desktop that ordinary programs can neither see nor control
    static bool Protected() {
        IntPtr d = OpenInputDesktop(0, false, 1);
        if (d == IntPtr.Zero) return true;
        try {
            StringBuilder s = new StringBuilder(64); int need;
            return GetUserObjectInformation(d, 2, s, 128, out need) && s.ToString() != "Default";
        } finally { CloseDesktop(d); }
    }

    // ---------- input ----------
    static void Mouse(uint flags, int dx, int dy, int data) {
        INPUT[] i = new INPUT[1];
        i[0].type = 0; i[0].u.mi.flags = flags; i[0].u.mi.dx = dx; i[0].u.mi.dy = dy; i[0].u.mi.data = data;
        SendInput(1, i, Marshal.SizeOf(typeof(INPUT)));
    }
    static void MoveTo(int x, int y) {
        int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = GetSystemMetrics(78), vh = GetSystemMetrics(79);
        Mouse(0xC001, (int)(((long)(x - vx) * 65536 + vw - 1) / vw), (int)(((long)(y - vy) * 65536 + vh - 1) / vh), 0);
    }
    // Windows ignores input while an administrator window or some security program is in front.
    // Then the cursor stays where it was, so clicks are dropped instead of landing in the wrong place.
    static bool misplaced = false;
    static bool Reached(int x, int y) { PT at; return !GetCursorPos(out at) || (Math.Abs(at.X - x) <= 3 && Math.Abs(at.Y - y) <= 3); }
    // Moving the cursor to where it already is changes nothing, but fails while input is being blocked
    static string barredBy = null;
    static void CheckInput() {
        PT at; string by = "";
        if (GetCursorPos(out at) && !SetCursorPos(at.X, at.Y)) {
            uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
            by = "?";
            try { by = System.Text.RegularExpressions.Regex.Replace(System.Diagnostics.Process.GetProcessById((int)pid).ProcessName, "[^A-Za-z0-9._ -]", ""); } catch (Exception) { }
        }
        if (by == barredBy) return;
        barredBy = by;
        Status("{\"barred\":\"" + by + "\"}");
    }
    static void MoveChecked(int x, int y) {
        MoveTo(x, y);
        if (Reached(x, y)) { misplaced = false; return; }
        Thread.Sleep(15);
        misplaced = !Reached(x, y);
        if (misplaced && (DateTime.UtcNow - lastBlocked).TotalMilliseconds > 250) { lastBlocked = DateTime.UtcNow; Status("{\"blocked\":true}"); }
    }
    static void Key(int vk, bool ext, bool down) {
        INPUT[] i = new INPUT[1];
        i[0].type = 1; i[0].u.ki.vk = (ushort)vk; i[0].u.ki.scan = (ushort)MapVirtualKey((uint)vk, 0);
        i[0].u.ki.flags = (ext ? 1u : 0u) | (down ? 0u : 2u);
        SendInput(1, i, Marshal.SizeOf(typeof(INPUT)));
        int id = vk | (ext ? 0x100 : 0);
        if (down) keys.Add(id); else keys.Remove(id);
    }
    static void Button(int b, bool down) {
        uint[] d = { 2, 8, 0x20 }, u = { 4, 0x10, 0x40 };
        Mouse(down ? d[b] : u[b], 0, 0, 0);
        if (down) buttons.Add(b); else buttons.Remove(b);
    }
    static void Type(string text) {
        List<INPUT> list = new List<INPUT>();
        foreach (char c in text) {
            for (int k = 0; k < 2; k++) {
                INPUT i = new INPUT(); i.type = 1; i.u.ki.scan = c; i.u.ki.flags = 4u | (k == 1 ? 2u : 0u);
                list.Add(i);
            }
        }
        if (list.Count > 0) SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf(typeof(INPUT)));
    }
    static void ReleaseAll() {
        lock (inputLock) {
            foreach (int b in new List<int>(buttons)) Button(b, false);
            foreach (int k in new List<int>(keys)) Key(k & 0xFF, (k & 0x100) != 0, false);
        }
    }
    static int N(string s) { return int.Parse(s, System.Globalization.CultureInfo.InvariantCulture); }

    static void Handle(string line) {
        string[] p = line.Split(' ');
        lastInput = DateTime.UtcNow;
        switch (p[0]) {
            case "h": return;
            case "a": lock (stateLock) { if (inflight > 0) inflight--; } wake.Set(); return;
            case "s": lock (stateLock) { monitor = N(p[1]); reset = true; } ReleaseAll(); wake.Set(); return;
            case "x": ReleaseAll(); return;
        }
        lock (inputLock) {
            switch (p[0]) {
                case "m": { // 0..65535 inside the shown monitor
                    int x = box.X + (int)((long)N(p[1]) * (box.Width - 1) / 65535), y = box.Y + (int)((long)N(p[2]) * (box.Height - 1) / 65535);
                    MoveChecked(x, y);
                    break;
                }
                case "r": { // relative pixels, kept inside the shown monitor
                    PT at; GetCursorPos(out at);
                    MoveChecked(Math.Max(box.Left, Math.Min(box.Right - 1, at.X + N(p[1]))), Math.Max(box.Top, Math.Min(box.Bottom - 1, at.Y + N(p[2]))));
                    break;
                }
                case "b": if (p[2] != "1" || !misplaced) Button(N(p[1]), p[2] == "1"); break;
                case "w": if (p[2] != "0") Mouse(0x800, 0, 0, N(p[2])); if (p[1] != "0") Mouse(0x1000, 0, 0, N(p[1])); break;
                case "k": Key(N(p[1]), p[2] == "1", p[3] == "1"); break;
                case "t": Type(Encoding.UTF8.GetString(Convert.FromBase64String(p[1]))); break;
            }
        }
        wake.Set();
    }
    static void ReadLoop() {
        try {
            using (StreamReader r = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false))) {
                string line;
                while ((line = r.ReadLine()) != null) { try { if (line.Length > 0) Handle(line); } catch (Exception) { } }
            }
        } catch (Exception) { }
        running = false; wake.Set();
    }
    static void GuardLoop() {
        while (running) {
            Thread.Sleep(500);
            if ((DateTime.UtcNow - lastInput).TotalSeconds > 3 && (keys.Count > 0 || buttons.Count > 0)) ReleaseAll();
        }
    }

    // ---------- capture ----------
    static ImageCodecInfo jpeg;
    static byte[] Encode(Bitmap bmp, Rectangle r, long quality) {
        using (Bitmap part = bmp.Clone(r, bmp.PixelFormat))
        using (EncoderParameters ep = new EncoderParameters(1))
        using (MemoryStream ms = new MemoryStream()) {
            ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
            part.Save(ms, jpeg, ep);
            return ms.ToArray();
        }
    }
    // Changed areas as a few horizontal bands, so a clock tick and typing do not become one huge rectangle
    static List<Rectangle> Diff(Bitmap a, Bitmap b) {
        int w = a.Width, h = a.Height; const int cell = 32;
        List<Rectangle> found = new List<Rectangle>();
        Rectangle all = new Rectangle(0, 0, w, h);
        BitmapData da = a.LockBits(all, ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb), db = b.LockBits(all, ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
        try {
            int top = -1, last = -1, left = w, right = 0;
            for (int y = 0; y <= h; y++) {
                bool changed = false;
                if (y < h) {
                    IntPtr ra = new IntPtr(da.Scan0.ToInt64() + (long)y * da.Stride), rb = new IntPtr(db.Scan0.ToInt64() + (long)y * db.Stride);
                    if (memcmp(ra, rb, new UIntPtr((uint)w * 4)) != 0) {
                        changed = true;
                        for (int x = 0; x < w; x += cell) {
                            if (x >= left && x + cell <= right) continue;
                            int n = Math.Min(cell, w - x);
                            if (memcmp(new IntPtr(ra.ToInt64() + x * 4), new IntPtr(rb.ToInt64() + x * 4), new UIntPtr((uint)n * 4)) != 0) { left = Math.Min(left, x); right = Math.Max(right, x + n); }
                        }
                        if (top < 0) top = y;
                        last = y;
                    }
                }
                if (!changed && top >= 0 && (y == h || y - last > 48)) {
                    found.Add(Rectangle.FromLTRB(left, top, right, last + 1));
                    top = -1; left = w; right = 0;
                }
            }
        } finally { a.UnlockBits(da); b.UnlockBits(db); }
        if (found.Count > 12) { Rectangle u = found[0]; foreach (Rectangle r in found) u = Rectangle.Union(u, r); found.Clear(); found.Add(u); }
        return found;
    }

    static void SendFrame(Bitmap bmp, List<Rectangle> rects, long quality, PT cur) {
        using (MemoryStream ms = new MemoryStream()) {
            BinaryWriter w = new BinaryWriter(ms);
            w.Write((byte)1); w.Write((ushort)bmp.Width); w.Write((ushort)bmp.Height);
            w.Write((short)Math.Max(-30000, Math.Min(30000, cur.X - box.X))); w.Write((short)Math.Max(-30000, Math.Min(30000, cur.Y - box.Y)));
            w.Write((byte)rects.Count);
            foreach (Rectangle r in rects) {
                byte[] data = Encode(bmp, r, quality);
                w.Write((ushort)r.X); w.Write((ushort)r.Y); w.Write((ushort)r.Width); w.Write((ushort)r.Height); w.Write((uint)data.Length); w.Write(data);
            }
            w.Flush();
            lock (stateLock) { inflight++; }
            Send(ms.GetBuffer(), (int)ms.Length);
        }
    }

    public static void Run() {
        try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware(); } catch (Exception) { SetProcessDPIAware(); }
        stdout = new BufferedStream(Console.OpenStandardOutput(), 65536);
        foreach (ImageCodecInfo c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") jpeg = c;
        List<Rectangle> screens = Monitors();
        box = screens[0];
        Thread reader = new Thread(ReadLoop); reader.IsBackground = true; reader.Start();
        Thread guard = new Thread(GuardLoop); guard.IsBackground = true; guard.Start();

        Bitmap now = null, before = null;
        Rectangle rough = Rectangle.Empty; // area last sent in low quality
        DateTime lastChange = DateTime.UtcNow, lastCheck = DateTime.MinValue;
        PT lastCur = new PT(); bool locked = false; int busy = 0;
        while (running) {
            bool fresh = false, wait;
            lock (stateLock) { wait = inflight >= 2; if (reset) { fresh = true; } }
            if (wait) { wake.WaitOne(1000); continue; }
            if (fresh || (DateTime.UtcNow - lastCheck).TotalSeconds > 1) {
                lastCheck = DateTime.UtcNow;
                bool p = Protected();
                if (!p && buttons.Count == 0) CheckInput();
                if (p != locked) { locked = p; Status("{\"locked\":" + (p ? "true" : "false") + "}"); if (!p) fresh = true; }
                List<Rectangle> list = Monitors();
                if (list.Count > 0) {
                    int index; lock (stateLock) { index = Math.Min(monitor, list.Count - 1); reset = false; }
                    if (fresh || list.Count != screens.Count || list[index] != box) {
                        screens = list; fresh = true;
                        lock (inputLock) { box = list[index]; }
                        Status("{\"screens\":" + list.Count + ",\"screen\":" + index + "}");
                    }
                }
            }
            if (locked) { wake.WaitOne(500); continue; }
            try {
                if (now == null || now.Size != box.Size) {
                    if (now != null) { now.Dispose(); before.Dispose(); }
                    now = new Bitmap(box.Width, box.Height, PixelFormat.Format32bppRgb); before = new Bitmap(box.Width, box.Height, PixelFormat.Format32bppRgb);
                    fresh = true;
                }
                using (Graphics g = Graphics.FromImage(now)) g.CopyFromScreen(box.X, box.Y, 0, 0, box.Size, CopyPixelOperation.SourceCopy);
            } catch (Exception) { wake.WaitOne(300); continue; }
            if (fresh) rough = Rectangle.Empty; // the old area may lie outside a smaller monitor
            PT cur; GetCursorPos(out cur);
            try {
            List<Rectangle> rects = fresh ? new List<Rectangle> { new Rectangle(0, 0, box.Width, box.Height) } : Diff(now, before);
            if (rects.Count > 0) {
                long area = 0; foreach (Rectangle r in rects) area += (long)r.Width * r.Height;
                bool big = area * 4 > (long)box.Width * box.Height;
                busy = big ? busy + 1 : 0;
                long q = fresh ? 70 : big && busy > 1 ? 45 : 75;
                if (q < 75) foreach (Rectangle r in rects) rough = rough.IsEmpty ? r : Rectangle.Union(rough, r);
                SendFrame(now, rects, q, cur);
                Bitmap t = before; before = now; now = t;
                lastChange = DateTime.UtcNow; lastCur = cur;
                wake.WaitOne(5);
            } else {
                double quiet = (DateTime.UtcNow - lastChange).TotalMilliseconds;
                if (!rough.IsEmpty && quiet > 250) { // sharpen once movement stops
                    SendFrame(now, new List<Rectangle> { rough }, 88, cur); rough = Rectangle.Empty; lastCur = cur; busy = 0;
                } else if (cur.X != lastCur.X || cur.Y != lastCur.Y) {
                    SendFrame(now, new List<Rectangle>(), 0, cur); lastCur = cur; lastChange = DateTime.UtcNow;
                }
                wake.WaitOne(quiet > 2000 ? 60 : 15); // rest when nothing moves
            }
            } catch (IOException) { break; // the server went away
            } catch (Exception e) { // one bad frame must not end the session
                Console.Error.WriteLine(e.GetType().Name); rough = Rectangle.Empty; lock (stateLock) { reset = true; } wake.WaitOne(300);
            }
        }
        ReleaseAll();
    }
}
"@
Add-Type -TypeDefinition $source -ReferencedAssemblies System.Drawing, System.Core
[LiveControl]::Run()
