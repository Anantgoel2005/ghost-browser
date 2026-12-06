; GhostStack Shield Inno Setup Script
; Generates standard Windows Setup executable (GhostStack-Shield-Setup-v1.1.exe)

#define MyAppName "GhostStack Shield"
#define MyAppVersion "1.1.0"
#define MyAppPublisher "Ghost Projects"
#define MyAppURL "https://github.com/whitecodercool"
#define MyAppExeName "GhostStack-Shield.vbs"

[Setup]
AppId={{D37F2890-E571-4A59-86B0-8328BF1E027A}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
DefaultDirName={localappdata}\Programs\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
OutputDir=..\release
OutputBaseFilename=GhostStack-Shield-Setup-v1.1
SetupIconFile=..\build\icon.ico
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=commandline
UninstallDisplayIcon={app}\icon.ico
UninstallDisplayName={#MyAppName}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\release\GhostStack-Shield-v1.1-win-x64\app.mjs"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release\GhostStack-Shield-v1.1-win-x64\runtime\*"; DestDir: "{app}\runtime"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\release\GhostStack-Shield-v1.1-win-x64\GhostStack-Shield.vbs"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release\GhostStack-Shield-v1.1-win-x64\GhostStack-Shield.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\build\icon.ico"; DestDir: "{app}"; DestName: "icon.ico"; Flags: ignoreversion
Source: "..\release\GhostStack-Shield-v1.1-win-x64\README.txt"; DestDir: "{app}"; Flags: ignoreversion isreadme

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\{#MyAppExeName}"""; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"
Name: "{group}\{#MyAppName} (Console Debug)"; Filename: "{app}\GhostStack-Shield.bat"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"; IconFilename: "{app}\icon.ico"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\{#MyAppExeName}"""; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"; Tasks: desktopicon

[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\{#MyAppExeName}"""; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: postinstall shellexec skipifsilent nowait

[UninstallRun]
; Reset proxy setting if it was active
Filename: "{sys}\reg.exe"; Parameters: "add ""HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings"" /v ProxyEnable /t REG_DWORD /d 0 /f"; Flags: runhidden; RunOnceId: "ResetProxyOnUninstall"
