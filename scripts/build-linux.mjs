import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as esbuild from 'esbuild';

const ROOT_DIR = process.cwd();
const RELEASE_DIR = path.join(ROOT_DIR, 'release');
const DIST_NAME = 'GhostStack-Shield-v1.1-linux-x64';
const DIST_DIR = path.join(RELEASE_DIR, DIST_NAME);
const RUNTIME_DIR = path.join(DIST_DIR, 'runtime');
const TAR_GZ_FILE = path.join(RELEASE_DIR, `${DIST_NAME}.tar.gz`);

const NODE_VERSION = 'v22.23.2';
const NODE_TAR_NAME = `node-${NODE_VERSION}-linux-x64.tar.gz`;
const NODE_TAR_URL = `https://nodejs.org/dist/${NODE_VERSION}/${NODE_TAR_NAME}`;
const NODE_TAR_SHA256 = 'b294a556e639d64338823920e5866c21c02741742d2e1529ee1a225c1ec9252a';

async function ensureLinuxNodeBinary(destBinPath) {
  const cachedTar = path.join(os.tmpdir(), NODE_TAR_NAME);
  let needDownload = true;

  if (fs.existsSync(cachedTar)) {
    const existingHash = crypto.createHash('sha256').update(fs.readFileSync(cachedTar)).digest('hex');
    if (existingHash === NODE_TAR_SHA256) {
      needDownload = false;
      console.log('[Linux Build] Using verified cached Linux Node.js runtime archive...');
    }
  }

  if (needDownload) {
    console.log(`[Linux Build] Downloading official Node.js ${NODE_VERSION} linux-x64...`);
    const res = await fetch(NODE_TAR_URL);
    if (!res.ok) {
      throw new Error(`Failed to download ${NODE_TAR_URL}: HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    if (hash !== NODE_TAR_SHA256) {
      throw new Error(`SHA-256 mismatch for ${NODE_TAR_NAME}: got ${hash}, expected ${NODE_TAR_SHA256}`);
    }
    fs.writeFileSync(cachedTar, buf);
    console.log('[Linux Build] Verified Node.js SHA-256 checksum.');
  }

  const tmpExtractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghoststack-linux-node-'));
  try {
    const member = `node-${NODE_VERSION}-linux-x64/bin/node`;
    execFileSync('tar', ['-xzf', cachedTar, '-C', tmpExtractDir, member], { stdio: 'inherit' });
    const extractedNode = path.join(tmpExtractDir, 'node-' + NODE_VERSION + '-linux-x64', 'bin', 'node');
    if (!fs.existsSync(extractedNode)) {
      throw new Error('Extracted Linux node binary missing');
    }
    fs.copyFileSync(extractedNode, destBinPath);
  } finally {
    fs.rmSync(tmpExtractDir, { recursive: true, force: true });
  }
}

function buildTarHeader({ name, mode, size, typeflag, mtime }) {
  const header = Buffer.alloc(512, 0);

  let relName = name.replace(/\\/g, '/');
  let prefix = '';
  if (Buffer.byteLength(relName) > 100) {
    const idx = relName.lastIndexOf('/', 154);
    if (idx > 0) {
      prefix = relName.slice(0, idx);
      relName = relName.slice(idx + 1);
    }
  }

  const writeStr = (off, len, str) => {
    const b = Buffer.from(str, 'utf8');
    b.copy(header, off, 0, Math.min(len, b.length));
  };
  const writeOct = (off, len, val) => {
    const s = val.toString(8).padStart(len - 1, '0') + '\0';
    header.write(s, off, len, 'ascii');
  };

  writeStr(0, 100, relName);
  writeOct(100, 8, mode);
  writeOct(108, 8, 0);
  writeOct(116, 8, 0);
  writeOct(124, 12, size);
  writeOct(136, 12, Math.floor(mtime / 1000));
  header.fill(0x20, 148, 156); // checksum placeholder spaces
  header.write(typeflag, 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  if (prefix) writeStr(345, 155, prefix);

  let sum = 0;
  for (let i = 0; i < 512; i++) sum += header[i];
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return header;
}

function createPosixTarGz(sourceRoot, tarRootName, outFile, execSet) {
  const chunks = [];
  const now = Date.now();

  function walk(dir, rel) {
    const dirTarPath = rel ? `${tarRootName}/${rel}/` : `${tarRootName}/`;
    chunks.push(buildTarHeader({ name: dirTarPath, mode: 0o755, size: 0, typeflag: '5', mtime: now }));

    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      const fullPath = path.join(dir, ent.name);
      const childRel = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        walk(fullPath, childRel);
      } else if (ent.isFile()) {
        const data = fs.readFileSync(fullPath);
        const mode = execSet.has(childRel) ? 0o755 : 0o644;
        chunks.push(buildTarHeader({
          name: `${tarRootName}/${childRel}`,
          mode,
          size: data.length,
          typeflag: '0',
          mtime: now
        }));
        chunks.push(data);
        const rem = data.length % 512;
        if (rem !== 0) {
          chunks.push(Buffer.alloc(512 - rem, 0));
        }
      }
    }
  }

  walk(sourceRoot, '');
  chunks.push(Buffer.alloc(1024, 0)); // EOF 2x512 zero blocks

  const tarBuffer = Buffer.concat(chunks);
  const gzBuffer = zlib.gzipSync(tarBuffer, { level: 9 });
  fs.writeFileSync(outFile, gzBuffer);
}

async function main() {
  console.log('[Linux Build] Preparing clean release directory...');
  if (!fs.existsSync(RELEASE_DIR)) fs.mkdirSync(RELEASE_DIR, { recursive: true });

  if (!fs.existsSync(DIST_DIR)) {
    fs.mkdirSync(DIST_DIR, { recursive: true });
  } else {
    for (const item of fs.readdirSync(DIST_DIR)) {
      if (item !== 'runtime') {
        fs.rmSync(path.join(DIST_DIR, item), { recursive: true, force: true });
      }
    }
  }
  if (!fs.existsSync(RUNTIME_DIR)) fs.mkdirSync(RUNTIME_DIR, { recursive: true });
  if (fs.existsSync(TAR_GZ_FILE)) fs.rmSync(TAR_GZ_FILE, { force: true });

  // 1. Bundle app.mjs with inline HTML using esbuild
  console.log('[Linux Build] Bundling app.mjs with embedded HUD...');
  const htmlContent = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'ghoststack-gui.html'), 'utf8');
  let sourceCode = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'ghoststack-gui.mjs'), 'utf8');

  const htmlJson = JSON.stringify(htmlContent);
  sourceCode = `const EMBEDDED_HTML = ${htmlJson};\n` + sourceCode.replace(
    "const html = fs.readFileSync(HTML_FILE, 'utf8');",
    "const html = fs.existsSync(HTML_FILE) ? fs.readFileSync(HTML_FILE, 'utf8') : EMBEDDED_HTML;"
  );

  const tempEntry = path.join(ROOT_DIR, 'temp-linux-entry.mjs');
  fs.writeFileSync(tempEntry, sourceCode, 'utf8');
  try {
    const bundleOutput = path.join(DIST_DIR, 'app.mjs');
    await esbuild.build({
      entryPoints: [tempEntry],
      bundle: true,
      platform: 'node',
      format: 'esm',
      banner: {
        js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);"
      },
      outfile: bundleOutput
    });
  } finally {
    if (fs.existsSync(tempEntry)) fs.unlinkSync(tempEntry);
  }

  // 2. Ensure bundled Node.js linux-x64 runtime
  const runtimeNode = path.join(RUNTIME_DIR, 'node');
  if (!fs.existsSync(runtimeNode)) {
    if (process.platform === 'linux' && process.arch === 'x64' && fs.existsSync(process.execPath)) {
      const realNode = fs.realpathSync(process.execPath);
      console.log('[Linux Build] Copying local Linux x64 Node.js runtime:', realNode);
      fs.copyFileSync(realNode, runtimeNode);
    } else {
      await ensureLinuxNodeBinary(runtimeNode);
    }
  }

  // 3. Copy icon.png
  const iconSrc = path.join(ROOT_DIR, 'build', 'icon.png');
  if (fs.existsSync(iconSrc)) {
    fs.copyFileSync(iconSrc, path.join(DIST_DIR, 'icon.png'));
  }

  // 4. Write POSIX launchers & install scripts (strictly LF line endings)
  const launcherSh = [
    '#!/usr/bin/env sh',
    'set -eu',
    'BASE_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)',
    'for arg in "$@"; do',
    '  case "$arg" in',
    '    --no-gui|--cli|--headless) export GHOSTSTACK_NO_GUI=1 ;;',
    '  esac',
    'done',
    'if [ -x "$BASE_DIR/runtime/node" ]; then',
    '  exec "$BASE_DIR/runtime/node" "$BASE_DIR/app.mjs"',
    'elif command -v node >/dev/null 2>&1; then',
    '  exec node "$BASE_DIR/app.mjs"',
    'else',
    '  echo "[GhostStack Shield] Node.js runtime not found in $BASE_DIR/runtime/node or PATH." >&2',
    '  exit 1',
    'fi',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(DIST_DIR, 'ghoststack-shield'), launcherSh, 'utf8');

  const installSh = [
    '#!/usr/bin/env sh',
    'set -eu',
    'SRC_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)',
    'DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"',
    'INSTALL_DIR="$DATA_HOME/ghoststack-shield"',
    'BIN_DIR="$HOME/.local/bin"',
    'APP_DIR="$DATA_HOME/applications"',
    'ICON_DIR="$DATA_HOME/icons/hicolor/256x256/apps"',
    '',
    'echo "[GhostStack Shield] Installing to $INSTALL_DIR..."',
    'rm -rf "$INSTALL_DIR"',
    'mkdir -p "$INSTALL_DIR" "$BIN_DIR" "$APP_DIR" "$ICON_DIR"',
    'cp -R "$SRC_DIR"/* "$INSTALL_DIR/"',
    'chmod +x "$INSTALL_DIR/ghoststack-shield" "$INSTALL_DIR/install.sh" "$INSTALL_DIR/uninstall.sh"',
    'if [ -f "$INSTALL_DIR/runtime/node" ]; then chmod +x "$INSTALL_DIR/runtime/node"; fi',
    'ln -sf "$INSTALL_DIR/ghoststack-shield" "$BIN_DIR/ghoststack-shield"',
    'if [ -f "$INSTALL_DIR/icon.png" ]; then cp "$INSTALL_DIR/icon.png" "$ICON_DIR/ghoststack-shield.png"; fi',
    '',
    'cat > "$APP_DIR/ghoststack-shield.desktop" <<EOF',
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=GhostStack Shield',
    'GenericName=DPI Circumvention & DoH Proxy',
    'Comment=Zero-Telemetry RFC-8484 DoH + 2ms SplitCast + Tor SOCKS5h',
    'Exec=$INSTALL_DIR/ghoststack-shield',
    'Icon=ghoststack-shield',
    'Terminal=false',
    'Categories=Network;Security;',
    'StartupNotify=true',
    'EOF',
    '',
    'if command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database "$APP_DIR" >/dev/null 2>&1 || true; fi',
    'if command -v gtk-update-icon-cache >/dev/null 2>&1; then gtk-update-icon-cache -f "$DATA_HOME/icons/hicolor" >/dev/null 2>&1 || true; fi',
    'echo "[GhostStack Shield] Installed cleanly. Run: ghoststack-shield (or launch from Application Menu)."',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(DIST_DIR, 'install.sh'), installSh, 'utf8');

  const uninstallSh = [
    '#!/usr/bin/env sh',
    'set -eu',
    'DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"',
    'INSTALL_DIR="$DATA_HOME/ghoststack-shield"',
    'if command -v gsettings >/dev/null 2>&1; then',
    '  gsettings set org.gnome.system.proxy mode none >/dev/null 2>&1 || true',
    'fi',
    'rm -f "$HOME/.local/bin/ghoststack-shield"',
    'rm -f "$DATA_HOME/applications/ghoststack-shield.desktop"',
    'rm -f "$DATA_HOME/icons/hicolor/256x256/apps/ghoststack-shield.png"',
    'rm -rf "$INSTALL_DIR"',
    'if command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database "$DATA_HOME/applications" >/dev/null 2>&1 || true; fi',
    'echo "[GhostStack Shield] Uninstalled cleanly and system proxy restored."',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(DIST_DIR, 'uninstall.sh'), uninstallSh, 'utf8');

  const readmeTxt = [
    '===============================================================',
    '  GhostStack Shield v1.1 - System-Wide DPI Evasion (Linux x64)',
    '===============================================================',
    '',
    'QUICK START (PORTABLE):',
    '  tar -xzf GhostStack-Shield-v1.1-linux-x64.tar.gz',
    '  cd GhostStack-Shield-v1.1-linux-x64',
    '  ./ghoststack-shield',
    '',
    'DESKTOP INSTALL (App Menu + ~/.local/bin/ghoststack-shield):',
    '  ./install.sh',
    '  (To remove later: ~/.local/share/ghoststack-shield/uninstall.sh)',
    '',
    'HEADLESS / TERMINAL / TILING WM MODE:',
    '  ./ghoststack-shield --no-gui',
    '  export HTTP_PROXY=http://127.0.0.1:18080 HTTPS_PROXY=http://127.0.0.1:18080',
    '',
    'SYSTEM PROXY SUPPORT:',
    '  - GNOME / GTK desktops: automatically toggled via gsettings.',
    '  - KDE Plasma: automatically toggled via kwriteconfig6 / kwriteconfig5.',
    '  - Cleanly restores proxy mode on exit / Ctrl+C / SIGTERM.',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(DIST_DIR, 'README.txt'), readmeTxt, 'utf8');

  // 5. Pack .tar.gz with explicit POSIX +x permissions
  console.log('[Linux Build] Compressing POSIX .tar.gz archive...');
  const execSet = new Set([
    'ghoststack-shield',
    'install.sh',
    'uninstall.sh',
    'runtime/node'
  ]);
  createPosixTarGz(DIST_DIR, DIST_NAME, TAR_GZ_FILE, execSet);

  const stat = fs.statSync(TAR_GZ_FILE);
  const sha = crypto.createHash('sha256').update(fs.readFileSync(TAR_GZ_FILE)).digest('hex');
  console.log('\n===============================================================');
  console.log('  [Linux Build SUCCESSFUL]');
  console.log(`  Archive: ${TAR_GZ_FILE}`);
  console.log(`  Size:    ${(stat.size / (1024 * 1024)).toFixed(2)} MB (${stat.size} bytes)`);
  console.log(`  SHA256:  ${sha}`);
  console.log('===============================================================\n');
}

main().catch((err) => {
  console.error('[Linux Build] Failed:', err);
  process.exit(1);
});
