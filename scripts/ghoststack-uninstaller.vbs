' GhostStack Shield Uninstaller
Option Explicit

Dim oShell, fso, strInstallDir, intChoice, strDesktopLnk, strStartMenuDir, strRegKey, bSilent

Set oShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

strInstallDir = fso.GetParentFolderName(WScript.ScriptFullName)

bSilent = False
Dim i
For i = 0 To WScript.Arguments.Count - 1
    If UCase(WScript.Arguments(i)) = "/SILENT" Or UCase(WScript.Arguments(i)) = "/VERYSILENT" Then
        bSilent = True
    End If
Next

If Not bSilent Then
    intChoice = oShell.Popup("Are you sure you want to completely uninstall GhostStack Shield and remove all of its components?", 0, "GhostStack Shield Uninstall", 36)

    If intChoice <> 6 Then ' 6 = Yes
        WScript.Quit
    End If
End If

' 1. Disable Windows Proxy to prevent leftover proxy states
On Error Resume Next
oShell.RegWrite "HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings\ProxyEnable", 0, "REG_DWORD"
On Error GoTo 0

' 2. Terminate any active GhostStack processes running from this folder
On Error Resume Next
oShell.Run "powershell -NoProfile -Command ""Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*" & strInstallDir & "*' } | Stop-Process -Force""", 0, True
On Error GoTo 0

' 3. Remove Desktop Shortcut
strDesktopLnk = oShell.SpecialFolders("Desktop") & "\GhostStack Shield.lnk"
If fso.FileExists(strDesktopLnk) Then
    On Error Resume Next
    fso.DeleteFile strDesktopLnk, True
    On Error GoTo 0
End If

' 4. Remove Start Menu Programs Folder
strStartMenuDir = oShell.SpecialFolders("Programs") & "\GhostStack Shield"
If fso.FolderExists(strStartMenuDir) Then
    On Error Resume Next
    fso.DeleteFolder strStartMenuDir, True
    On Error GoTo 0
End If

' 5. Remove Windows Add/Remove Programs Registry Key
strRegKey = "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\GhostStackShield\"
On Error Resume Next
oShell.RegDelete strRegKey
On Error GoTo 0

' 6. Clean up installation folder via background CMD delayed deletion
Dim strDelCmd
strDelCmd = "cmd.exe /c ping 127.0.0.1 -n 2 > nul & rd /s /q """ & strInstallDir & """"
oShell.Run strDelCmd, 0, False

If Not bSilent Then
    oShell.Popup "GhostStack Shield was successfully uninstalled from your PC.", 0, "GhostStack Shield Uninstall", 64
End If
