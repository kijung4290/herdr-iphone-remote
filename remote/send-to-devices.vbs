' Explorer menu helper: leaves one note file per selected item in %LOCALAPPDATA%\vscode-remote\outbox.
' Nothing is sent over the network here. The remote server reads the notes. (See explorer-menu.ps1)
Option Explicit
Dim fso, shell, root, dir, item, id, note, tries, saved
If WScript.Arguments.Count = 0 Then WScript.Quit 1
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\vscode-remote"
dir = root & "\outbox"
On Error Resume Next
If Not fso.FolderExists(root) Then fso.CreateFolder root
If Not fso.FolderExists(dir) Then fso.CreateFolder dir
For Each item In WScript.Arguments
  saved = False
  For tries = 1 To 20
    Err.Clear
    id = "e" & Replace(fso.GetTempName, ".tmp", "") & Replace(fso.GetTempName, ".tmp", "")
    Set note = fso.CreateTextFile(dir & "\" & id & ".tmp", False, True)
    If Err.Number = 0 Then
      note.Write item
      note.Close
      fso.MoveFile dir & "\" & id & ".tmp", dir & "\" & id & ".txt"
      If Err.Number = 0 Then saved = True : Exit For
    End If
  Next
  If Not saved Then WScript.Quit 2
Next
