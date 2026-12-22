# PC에서 복사한 글을 알려 주는 일꾼 (clip-history.js가 띄운다). 기록은 여기서 저장하지 않고 표준 출력으로만 넘긴다.
# 표준 출력: 한 줄에 글 하나 (UTF-8 base64). 표준 입력이 닫히면 끝난다.
# 비밀번호 관리 프로그램 등이 '기록하지 마세요'라고 표시한 글, 그림·파일, 20만 자가 넘는 글은 건너뛴다.
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @"
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public class ClipboardWatch : NativeWindow {
    [DllImport("user32.dll", SetLastError = true)] static extern bool AddClipboardFormatListener(IntPtr h);
    const int Limit = 200000;
    string last = null;

    ClipboardWatch() {
        CreateParams p = new CreateParams();
        p.Parent = new IntPtr(-3); // message-only window
        CreateHandle(p);
        AddClipboardFormatListener(Handle);
        Read();
    }
    protected override void WndProc(ref Message m) {
        if (m.Msg == 0x031D) Read(); // WM_CLIPBOARDUPDATE
        base.WndProc(ref m);
    }
    // Password managers and browsers mark secrets with these formats
    static bool Private(IDataObject d) {
        if (d.GetDataPresent("ExcludeClipboardContentFromMonitorProcessing", false)) return true;
        foreach (string name in new string[] { "CanIncludeInClipboardHistory", "CanUploadToCloudClipboard" }) {
            if (!d.GetDataPresent(name, false)) continue;
            MemoryStream s = d.GetData(name, false) as MemoryStream;
            if (s == null || s.Length < 4 || BitConverter.ToInt32(s.ToArray(), 0) == 0) return true;
        }
        return false;
    }
    void Read() {
        for (int i = 0; i < 8; i++) { // another program may be holding the clipboard for a moment
            try {
                IDataObject d = Clipboard.GetDataObject();
                if (d == null || Private(d) || !d.GetDataPresent(DataFormats.UnicodeText)) { last = null; return; }
                string text = d.GetData(DataFormats.UnicodeText) as string;
                if (string.IsNullOrEmpty(text) || text.Length > Limit || text == last) return;
                last = text;
                Console.Out.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(text)));
                Console.Out.Flush();
                return;
            } catch (ExternalException) { Thread.Sleep(60); }
        }
    }
    public static void Run() {
        Thread t = new Thread(delegate() { try { while (Console.In.ReadLine() != null) { } } catch (Exception) { } Environment.Exit(0); });
        t.IsBackground = true; t.Start();
        ClipboardWatch w = new ClipboardWatch();
        Application.Run();
        GC.KeepAlive(w);
    }
}
"@
[ClipboardWatch]::Run()
