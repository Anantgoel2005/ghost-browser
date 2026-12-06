import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT_DIR = process.cwd();
const RELEASE_DIR = path.join(ROOT_DIR, 'release');
const DIST_DIR = path.join(RELEASE_DIR, 'GhostStack-Shield-v1.1-win-x64');
const RUNTIME_DIR = path.join(DIST_DIR, 'runtime');
const ZIP_FILE = path.join(RELEASE_DIR, 'GhostStack-Shield-v1.1-win-x64.zip');

console.log('[Build] Cleaning previous release artifacts...');
if (!fs.existsSync(RELEASE_DIR)) fs.mkdirSync(RELEASE_DIR, { recursive: true });
if (!fs.existsSync(DIST_DIR)) {
  fs.mkdirSync(DIST_DIR, { recursive: true });
} else {
  for (const item of fs.readdirSync(DIST_DIR)) {
    if (item !== 'runtime') {
      try { fs.rmSync(path.join(DIST_DIR, item), { recursive: true, force: true }); } catch {}
    }
  }
}
if (fs.existsSync(ZIP_FILE)) {
  try { fs.rmSync(ZIP_FILE, { force: true }); } catch {}
}
if (!fs.existsSync(RUNTIME_DIR)) fs.mkdirSync(RUNTIME_DIR, { recursive: true });

// 1. Prepare bundled app.mjs with embedded HTML
console.log('[Build] Inlining HTML and bundling dependencies with esbuild...');
const htmlContent = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'ghoststack-gui.html'), 'utf8');
let sourceCode = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'ghoststack-gui.mjs'), 'utf8');

const htmlJson = JSON.stringify(htmlContent);
sourceCode = `const EMBEDDED_HTML = ${htmlJson};\n` + sourceCode.replace(
  "const html = fs.readFileSync(HTML_FILE, 'utf8');",
  "const html = fs.existsSync(HTML_FILE) ? fs.readFileSync(HTML_FILE, 'utf8') : EMBEDDED_HTML;"
);

const tempEntry = path.join(ROOT_DIR, 'temp-entry.mjs');
fs.writeFileSync(tempEntry, sourceCode, 'utf8');

const bundleOutput = path.join(DIST_DIR, 'app.mjs');
const esbuildBin = path.join(ROOT_DIR, 'node_modules', 'esbuild', 'bin', 'esbuild');
execSync(
  `node "${esbuildBin}" "${tempEntry}" --bundle --platform=node --format=esm --banner:js="import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" --outfile="${bundleOutput}"`,
  { stdio: 'inherit' }
);
fs.unlinkSync(tempEntry);

// 2. Copy official signed node.exe
console.log('[Build] Copying portable Node.js runtime...');
const defaultNodePath = 'C:\\Program Files\\nodejs\\node.exe';
const nodePath = fs.existsSync(defaultNodePath) ? defaultNodePath : process.execPath;
fs.copyFileSync(nodePath, path.join(RUNTIME_DIR, 'node.exe'));

// 3. Copy application icon
console.log('[Build] Copying icon...');
const iconPath = path.join(ROOT_DIR, 'build', 'icon.ico');
if (fs.existsSync(iconPath)) {
  fs.copyFileSync(iconPath, path.join(DIST_DIR, 'icon.ico'));
}

// 4. Create Windows Application Shortcut (.lnk) with Shield Icon
console.log('[Build] Creating Windows Application Shortcut with Shield Icon...');
try {
  execSync(`cscript //nologo "${path.join(ROOT_DIR, 'scripts', 'create-shortcut.vbs')}"`, { stdio: 'inherit' });
} catch (err) {
  console.warn('[Build] Warning creating shortcut:', err.message);
}

// 5. Create silent launcher (VBScript) and batch launcher (for fallback)
console.log('[Build] Creating launchers...');
const vbsContent = `' GhostStack Shield Silent Launcher
Set oShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
strDir = fso.GetParentFolderName(WScript.ScriptFullName)
strNode = """" & strDir & "\\runtime\\node.exe"""
strApp = """" & strDir & "\\app.mjs"""
oShell.Run strNode & " " & strApp, 0, False
`;
fs.writeFileSync(path.join(DIST_DIR, 'GhostStack-Shield.vbs'), vbsContent, 'utf8');

const batContent = `@echo off
title GhostStack Shield
cd /d "%~dp0"
echo ===================================================
echo   GhostStack Shield - System-Wide DPI Evasion
echo ===================================================
echo Starting proxy and opening dashboard window...
echo.
"%~dp0runtime\\node.exe" "%~dp0app.mjs"
if %ERRORLEVEL% NEQ 0 pause
`;
fs.writeFileSync(path.join(DIST_DIR, 'GhostStack-Shield.bat'), batContent, 'utf8');

// 6. Copy Installer & Uninstaller scripts
console.log('[Build] Adding SAC-safe installer & uninstaller...');
const installerVbs = path.join(ROOT_DIR, 'scripts', 'ghoststack-installer.vbs');
const uninstallerVbs = path.join(ROOT_DIR, 'scripts', 'ghoststack-uninstaller.vbs');
const setupCmd = path.join(ROOT_DIR, 'scripts', 'Setup.cmd');

if (fs.existsSync(installerVbs)) {
  fs.copyFileSync(installerVbs, path.join(DIST_DIR, 'GhostStack-Shield-Installer.vbs'));
}
if (fs.existsSync(uninstallerVbs)) {
  fs.copyFileSync(uninstallerVbs, path.join(DIST_DIR, 'uninstall.vbs'));
}
if (fs.existsSync(setupCmd)) {
  fs.copyFileSync(setupCmd, path.join(DIST_DIR, 'Setup.cmd'));
}

// 7. Create user-facing README.txt
const readmeContent = `===============================================================
  GhostStack Shield v1.1 - System-Wide DPI Evasion (PC Variant)
===============================================================

TWO WAYS TO USE:

METHOD 1: FULL INSTALLER (Recommended)
--------------------------------------
- Run "Setup.cmd" OR double-click "GhostStack-Shield-Installer.vbs".
- Or if downloading separately, run "GhostStack-Shield-Setup-v1.1.exe".
- Installs to %LocalAppData%\\Programs\\GhostStack Shield
- Automatically creates Desktop and Start Menu shortcuts with icon.
- Registers in Windows Settings (Add or Remove Programs) with full uninstaller.

METHOD 2: PORTABLE (No Installation)
------------------------------------
- Simply double-click "GhostStack Shield" (Application shortcut)
  or run "GhostStack-Shield.bat" for debug logging.
- Runs entirely from this folder without touching system directories.

WHAT IT DOES:
- Launches a clean, InPrivate ephemeral HUD window (zero disk trace).
- Automatically configures Windows system proxy dynamically (no port clashes).
- Uses RFC 8484 HTTP/2 Encrypted DNS (Mullvad Zero-Log / Cloudflare / Quad9).
- Fragments outgoing TLS ClientHello packets (2ms Turbo SplitCast) across
  TCP to bypass DPI firewalls with minimal latency.
- Blocks third-party trackers & telemetry domains at proxy level.
- Supports optional Fail-Closed Tor SOCKS5h routing for full IP anonymity.
- Zero telemetry, zero browsing logs stored on disk.
- Closing the app or clicking "Pause Shield" restores network settings.

REQUIREMENTS:
- Windows 10 or Windows 11 (64-bit).
- Compatible with Windows Smart App Control and Device Guard.
`;
fs.writeFileSync(path.join(DIST_DIR, 'README.txt'), readmeContent, 'utf8');

// 8. Compile full Windows Setup Wizard (.exe) with Inno Setup
const innoPaths = [
  path.join(process.env.LOCALAPPDATA || 'C:\\Users\\Anant Goel\\AppData\\Local', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
  'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe',
  'C:\\Program Files\\Inno Setup 6\\ISCC.exe'
];
const innoCompiler = innoPaths.find((p) => fs.existsSync(p));
const innoScript = path.join(ROOT_DIR, 'scripts', 'ghoststack-installer.iss');
if (innoCompiler && fs.existsSync(innoScript)) {
  console.log('[Build] Compiling Windows Setup Wizard (GhostStack-Shield-Setup-v1.1.exe)...');
  try {
    execSync(`"${innoCompiler}" "${innoScript}"`, { stdio: 'inherit' });
  } catch (e) {
    console.warn('[Build] Inno Setup compile notice:', e.message);
  }
}

// 9. Create ZIP archive
console.log('[Build] Packaging into standalone ZIP distribution...');
execSync(`powershell -NoProfile -Command "Compress-Archive -Path '${DIST_DIR}\\*' -DestinationPath '${ZIP_FILE}' -CompressionLevel Optimal"`, { stdio: 'inherit' });

console.log('\n===============================================================');
console.log('  [Build SUCCESSFUL]');
console.log('  Setup Wizard:   ' + path.join(RELEASE_DIR, 'GhostStack-Shield-Setup-v1.1.exe'));
console.log('  Installer:      ' + path.join(DIST_DIR, 'GhostStack-Shield-Installer.vbs'));
console.log('  Portable ZIP:   ' + ZIP_FILE);
console.log('===============================================================\n');
