' GhostStack Shield Graphical Setup Wizard (SAC & Device Guard Compatible)
Option Explicit

Dim oShell, fso, strSourceDir, strTargetDir, intChoice, oShortcut, strProgramsDir, strIcon, bSilent, bNoLaunch, strBase

Set oShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

strSourceDir = fso.GetParentFolderName(WScript.ScriptFullName)
strTargetDir = oShell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Programs\GhostStack Shield"

bSilent = False
bNoLaunch = False

Dim i
For i = 0 To WScript.Arguments.Count - 1
    If UCase(WScript.Arguments(i)) = "/SILENT" Or UCase(WScript.Arguments(i)) = "/VERYSILENT" Then
        bSilent = True
    End If
    If UCase(WScript.Arguments(i)) = "/NOLAUNCH" Then
        bNoLaunch = True
    End If
Next

If Not bSilent Then
    intChoice = oShell.Popup("Welcome to GhostStack Shield Setup (v1.1.0)!" & vbCrLf & vbCrLf & _
        "GhostStack Shield provides system-wide DPI evasion (SplitCast TLS fragmentation & DNS-over-HTTPS) for all browsers and apps." & vbCrLf & vbCrLf & _
        "Install Location:" & vbCrLf & strTargetDir & vbCrLf & vbCrLf & _
        "Click OK to install GhostStack Shield on your PC, or Cancel to abort.", 0, "GhostStack Shield Setup", 1 + 64)

    If intChoice <> 1 Then ' 1 = OK
        WScript.Quit
    End If
End If

' Resolve base folder for source files (supports running from release/ or scripts/)
strBase = strSourceDir
If Not fso.FileExists(strBase & "\app.mjs") Then
    If fso.FileExists(strBase & "\..\release\GhostStack-Shield-v1.1-win-x64\app.mjs") Then
        strBase = fso.GetAbsolutePathName(strBase & "\..\release\GhostStack-Shield-v1.1-win-x64")
    End If
End If

' Ensure target directory exists
If Not fso.FolderExists(oShell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Programs") Then
    On Error Resume Next
    fso.CreateFolder oShell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Programs"
    On Error GoTo 0
End If

If Not fso.FolderExists(strTargetDir) Then
    On Error Resume Next
    fso.CreateFolder strTargetDir
    On Error GoTo 0
End If

If Not fso.FolderExists(strTargetDir & "\runtime") Then
    On Error Resume Next
    fso.CreateFolder strTargetDir & "\runtime"
    On Error GoTo 0
End If

' Copy application files
On Error Resume Next
If fso.FileExists(strBase & "\runtime\node.exe") Then
    fso.CopyFile strBase & "\runtime\node.exe", strTargetDir & "\runtime\node.exe", True
End If
If fso.FileExists(strBase & "\app.mjs") Then
    fso.CopyFile strBase & "\app.mjs", strTargetDir & "\app.mjs", True
End If
If fso.FileExists(strBase & "\GhostStack-Shield.vbs") Then
    fso.CopyFile strBase & "\GhostStack-Shield.vbs", strTargetDir & "\GhostStack-Shield.vbs", True
End If
If fso.FileExists(strBase & "\GhostStack-Shield.bat") Then
    fso.CopyFile strBase & "\GhostStack-Shield.bat", strTargetDir & "\GhostStack-Shield.bat", True
End If
If fso.FileExists(strBase & "\icon.ico") Then
    fso.CopyFile strBase & "\icon.ico", strTargetDir & "\icon.ico", True
ElseIf fso.FileExists(strSourceDir & "\..\build\icon.ico") Then
    fso.CopyFile strSourceDir & "\..\build\icon.ico", strTargetDir & "\icon.ico", True
End If
If fso.FileExists(strBase & "\README.txt") Then
    fso.CopyFile strBase & "\README.txt", strTargetDir & "\README.txt", True
End If
If fso.FileExists(strSourceDir & "\ghoststack-uninstaller.vbs") Then
    fso.CopyFile strSourceDir & "\ghoststack-uninstaller.vbs", strTargetDir & "\uninstall.vbs", True
ElseIf fso.FileExists(strBase & "\uninstall.vbs") Then
    fso.CopyFile strBase & "\uninstall.vbs", strTargetDir & "\uninstall.vbs", True
End If
On Error GoTo 0

strIcon = strTargetDir & "\icon.ico"

' 1. Create Desktop Shortcut
Set oShortcut = oShell.CreateShortcut(oShell.SpecialFolders("Desktop") & "\GhostStack Shield.lnk")
oShortcut.TargetPath = oShell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\wscript.exe"
oShortcut.Arguments = """" & strTargetDir & "\GhostStack-Shield.vbs"""
oShortcut.WorkingDirectory = strTargetDir
oShortcut.Description = "GhostStack Shield - System-Wide DPI Evasion"
If fso.FileExists(strIcon) Then
    oShortcut.IconLocation = strIcon & ",0"
End If
oShortcut.Save

' 2. Create Start Menu Programs Folder & Shortcuts
strProgramsDir = oShell.SpecialFolders("Programs") & "\GhostStack Shield"
If Not fso.FolderExists(strProgramsDir) Then
    On Error Resume Next
    fso.CreateFolder strProgramsDir
    On Error GoTo 0
End If

Set oShortcut = oShell.CreateShortcut(strProgramsDir & "\GhostStack Shield.lnk")
oShortcut.TargetPath = oShell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\wscript.exe"
oShortcut.Arguments = """" & strTargetDir & "\GhostStack-Shield.vbs"""
oShortcut.WorkingDirectory = strTargetDir
oShortcut.Description = "GhostStack Shield"
If fso.FileExists(strIcon) Then
    oShortcut.IconLocation = strIcon & ",0"
End If
oShortcut.Save

Set oShortcut = oShell.CreateShortcut(strProgramsDir & "\GhostStack Shield (Console Debug).lnk")
oShortcut.TargetPath = strTargetDir & "\GhostStack-Shield.bat"
oShortcut.WorkingDirectory = strTargetDir
oShortcut.Description = "GhostStack Shield (Console Debug Mode)"
If fso.FileExists(strIcon) Then
    oShortcut.IconLocation = strIcon & ",0"
End If
oShortcut.Save

Set oShortcut = oShell.CreateShortcut(strProgramsDir & "\Uninstall GhostStack Shield.lnk")
oShortcut.TargetPath = oShell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\wscript.exe"
oShortcut.Arguments = """" & strTargetDir & "\uninstall.vbs"""
oShortcut.WorkingDirectory = strTargetDir
oShortcut.Description = "Uninstall GhostStack Shield"
If fso.FileExists(strIcon) Then
    oShortcut.IconLocation = strIcon & ",0"
End If
oShortcut.Save

' 3. Register in Windows Add/Remove Programs (Registry)
Dim strRegBase
strRegBase = "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\GhostStackShield\"
On Error Resume Next
oShell.RegWrite strRegBase & "DisplayName", "GhostStack Shield", "REG_SZ"
oShell.RegWrite strRegBase & "DisplayVersion", "1.1.0", "REG_SZ"
oShell.RegWrite strRegBase & "Publisher", "Ghost Projects", "REG_SZ"
oShell.RegWrite strRegBase & "InstallLocation", strTargetDir, "REG_SZ"
oShell.RegWrite strRegBase & "UninstallString", """" & oShell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\wscript.exe"" """ & strTargetDir & "\uninstall.vbs""", "REG_SZ"
If fso.FileExists(strIcon) Then
    oShell.RegWrite strRegBase & "DisplayIcon", strIcon, "REG_SZ"
End If
oShell.RegWrite strRegBase & "NoModify", 1, "REG_DWORD"
oShell.RegWrite strRegBase & "NoRepair", 1, "REG_DWORD"
oShell.RegWrite strRegBase & "EstimatedSize", 68000, "REG_DWORD"
On Error GoTo 0

' 4. Completion prompt
If Not bSilent Then
    intChoice = oShell.Popup("Installation Complete!" & vbCrLf & vbCrLf & _
        "GhostStack Shield has been installed on your PC." & vbCrLf & _
        "- Desktop shortcut created" & vbCrLf & _
        "- Start Menu shortcut created" & vbCrLf & _
        "- Registered in Windows Installed Apps" & vbCrLf & vbCrLf & _
        "Would you like to launch GhostStack Shield now?", 0, "GhostStack Shield Setup", 4 + 64)

    If intChoice = 6 And Not bNoLaunch Then ' 6 = Yes
        oShell.Run """" & oShell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\wscript.exe"" """ & strTargetDir & "\GhostStack-Shield.vbs""", 0, False
    End If
End If
