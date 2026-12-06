import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT_DIR = process.cwd();
const WEBSITE_DIR = path.join(ROOT_DIR, 'website');
const RELEASE_DIR = path.join(ROOT_DIR, 'release');
const SITE_DIR = path.join(ROOT_DIR, '_site');
const SITE_RELEASE_DIR = path.join(SITE_DIR, 'release');

const ARTIFACT_NAMES = [
  'GhostStack-Shield-Setup-v1.1.exe',
  'GhostStack-Shield-v1.1-linux-x64.tar.gz',
  'GhostStack-Shield-v1.1-win-x64.zip',
  'GhostStack-Shield-Android.apk',
  'GhostStack-Shield-iOS.mobileconfig'
];

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / 1024).toFixed(2)} KB`;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function main() {
  if (fs.existsSync(SITE_DIR)) {
    fs.rmSync(SITE_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(SITE_RELEASE_DIR, { recursive: true });

  // 1. Copy static site files
  fs.cpSync(WEBSITE_DIR, SITE_DIR, { recursive: true });
  fs.writeFileSync(path.join(SITE_DIR, '.nojekyll'), '', 'utf8');

  // 2. Copy root security/contributing docs linked in footer
  for (const docFile of ['SECURITY.md', 'CONTRIBUTING.md']) {
    const src = path.join(ROOT_DIR, docFile);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(SITE_DIR, docFile));
    }
  }

  // 3. Copy release binaries & compute exact live SHA-256 + sizes
  const indexPath = path.join(SITE_DIR, 'index.html');
  let indexHtml = fs.readFileSync(indexPath, 'utf8');

  for (const name of ARTIFACT_NAMES) {
    const src = path.join(RELEASE_DIR, name);
    if (!fs.existsSync(src)) {
      console.warn(`[Pages] Skipping missing artifact: ${name}`);
      continue;
    }
    fs.copyFileSync(src, path.join(SITE_RELEASE_DIR, name));

    const data = fs.readFileSync(src);
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    const sizeLabel = formatSize(data.length);

    // Update SHA-256 and SIZE inside the matching card block in index.html
    const cardPattern = new RegExp(
      `(<h3>${escapeRegExp(name)}<\\/h3>[\\s\\S]*?<span>SIZE:\\s*)[^<]+(<\\/span>[\\s\\S]*?<span class="sha-text">SHA256:\\s*)[0-9a-f]{64}(<\\/span>[\\s\\S]*?data-copy=")[0-9a-f]{64}(")`,
      'i'
    );
    indexHtml = indexHtml.replace(cardPattern, `$1${sizeLabel}$2${sha256}$3${sha256}$4`);
    console.log(`[Pages] Staged ${name} (${sizeLabel}, sha256=${sha256.slice(0, 12)}...)`);
  }

  fs.writeFileSync(indexPath, indexHtml, 'utf8');
  console.log(`[Pages] Static site ready at ${SITE_DIR}`);
}

main();
