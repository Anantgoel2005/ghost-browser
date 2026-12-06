Set ws = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
strDir = fso.GetAbsolutePathName("release\GhostStack-Shield-v1.1-win-x64")
Set s = ws.CreateShortcut(strDir & "\GhostStack Shield.lnk")
s.TargetPath = "wscript.exe"
s.Arguments = """" & strDir & "\GhostStack-Shield.vbs"""
s.WorkingDirectory = strDir
s.IconLocation = ws.ExpandEnvironmentStrings("%SystemRoot%\System32\imageres.dll") & ",106"
s.Description = "GhostStack Shield - System-Wide DPI Evasion"
s.Save
