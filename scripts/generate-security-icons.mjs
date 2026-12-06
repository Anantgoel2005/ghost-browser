import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const BUILD_DIR = path.join(ROOT, 'build');
const RES_DIR = path.join(ROOT, 'resources');
const WEB_ASSETS = path.join(ROOT, 'website', 'assets');
const ANDROID_RES = path.join(ROOT, 'Android', 'android', 'app', 'src', 'main', 'res');

// ── Minimal Pure-Node PNG & Multi-Size ICO Encoder ───────────────────────────
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function encodeICO(entries) {
  // entries: [{ size, pngBuffer }]
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICON
  header.writeUInt16LE(entries.length, 4);

  let offset = 6 + entries.length * 16;
  const dirEntries = [];
  for (const e of entries) {
    const d = Buffer.alloc(16);
    d[0] = e.size >= 256 ? 0 : e.size;
    d[1] = e.size >= 256 ? 0 : e.size;
    d[2] = 0;
    d[3] = 0;
    d.writeUInt16LE(1, 4);
    d.writeUInt16LE(32, 6);
    d.writeUInt32LE(e.pngBuffer.length, 8);
    d.writeUInt32LE(offset, 12);
    dirEntries.push(d);
    offset += e.pngBuffer.length;
  }
  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.pngBuffer)]);
}

// ── 2D Signed Distance Geometry Helpers ──────────────────────────────────────
function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  let t = lenSq > 0 ? (wx * vx + wy * vy) / lenSq : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const dx = px - (ax + t * vx);
  const dy = py - (ay + t * vy);
  return Math.hypot(dx, dy);
}

// Signed distance to a closed convex/concave polygon (negative inside, positive outside)
function sdPolygon(px, py, poly) {
  let d = Infinity;
  let s = 1;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i, i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[j];
    const segD = distToSegment(px, py, ax, ay, bx, by);
    if (segD < d) d = segD;

    const c1 = py >= ay;
    const c2 = py < by;
    const c3 = (bx - ax) * (py - ay) > (by - ay) * (px - ax);
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * d;
}

// Angular tactical shield polygon
const SHIELD_POLY = [
  [0.0, -0.78],
  [0.42, -0.70],
  [0.64, -0.50],
  [0.58, 0.12],
  [0.34, 0.54],
  [0.0, 0.80],
  [-0.34, 0.54],
  [-0.58, 0.12],
  [-0.64, -0.50],
  [-0.42, -0.70]
];

function blendPixel(dstR, dstG, dstB, dstA, srcR, srcG, srcB, srcA) {
  const a = srcA + dstA * (1 - srcA);
  if (a <= 0.0001) return [0, 0, 0, 0];
  const r = (srcR * srcA + dstR * dstA * (1 - srcA)) / a;
  const g = (srcG * srcA + dstG * dstA * (1 - srcA)) / a;
  const b = (srcB * srcA + dstB * dstA * (1 - srcA)) / a;
  return [r, g, b, a];
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Evaluate GhostStack Shield tactical security emblem at normalized coords (nx, ny) in [-1, 1].
 */
function sampleEmblem(nx, ny, pxWidth, opts = {}) {
  const scale = opts.scale || 1.0;
  const x = nx / scale;
  const y = ny / scale;
  const aa = Math.max(0.012, 2.2 / (pxWidth * scale));

  let r = 0, g = 0, b = 0, a = 0;

  if (opts.bg) {
    [r, g, b, a] = [opts.bg[0] / 255, opts.bg[1] / 255, opts.bg[2] / 255, (opts.bg[3] ?? 255) / 255];
  }

  // Diagonal split fracture plane dividing upper-left 1-byte shard from main shield
  // Plane normal pointing down-right: 0.72*x + 0.69*y = -0.34
  const splitPlane = 0.72 * x + 0.69 * y + 0.34;
  const cutHalf = 0.042;

  // Offset coordinates for the detached 1-byte shard (upper-left)
  const sx = x + 0.052;
  const sy = y + 0.052;
  const splitPlaneShard = 0.72 * sx + 0.69 * sy + 0.34;

  // 1. Main shield body (right/bottom side of fracture)
  const dPolyMain = Math.max(sdPolygon(x, y, SHIELD_POLY), -(splitPlane - cutHalf));
  const mainMask = 1 - smoothstep(-aa, aa, dPolyMain);

  if (mainMask > 0.001) {
    // Deep matte gunmetal interior (#070c12) with subtle phosphor core glow
    const centerDist = Math.hypot(x - 0.04, y - 0.05);
    const glow = Math.max(0, 1 - centerDist / 0.72) * 0.14;
    const fillR = 0.025;
    const fillG = 0.048 + glow * 0.9;
    const fillB = 0.072 + glow * 0.5;
    [r, g, b, a] = blendPixel(r, g, b, a, fillR, fillG, fillB, mainMask * 0.98);
  }

  // Main shield complete perimeter bevel including laser-cut diagonal edge (#00ff88)
  const dBorderMain = Math.abs(dPolyMain + 0.032) - 0.034;
  const borderMainMask = 1 - smoothstep(-aa, aa, dBorderMain);
  if (borderMainMask > 0.001) {
    [r, g, b, a] = blendPixel(r, g, b, a, 0.0, 1.0, 0.533, borderMainMask);
  }

  // 2. Detached upper-left SplitCast shard (wire cyan #38bdf8 complete perimeter + obsidian fill)
  const dPolyShard = Math.max(sdPolygon(sx, sy, SHIELD_POLY), splitPlaneShard + cutHalf);
  const shardFillMask = 1 - smoothstep(-aa, aa, dPolyShard);
  if (shardFillMask > 0.001) {
    [r, g, b, a] = blendPixel(r, g, b, a, 0.035, 0.085, 0.135, shardFillMask * 0.98);
  }
  const dBorderShard = Math.abs(dPolyShard + 0.032) - 0.034;
  const borderShardMask = 1 - smoothstep(-aa, aa, dBorderShard);
  if (borderShardMask > 0.001) {
    [r, g, b, a] = blendPixel(r, g, b, a, 0.22, 0.74, 0.97, borderShardMask);
  }

  // 3. Sharp Terminal Prompt Emblem centered inside main shield plate: `>_`
  const dChevTop = distToSegment(x, y, -0.10, -0.08, 0.11, 0.08) - 0.046;
  const dChevBot = distToSegment(x, y, 0.11, 0.08, -0.10, 0.24) - 0.046;
  const dChev = Math.min(dChevTop, dChevBot);
  const chevMask = 1 - smoothstep(-aa, aa, dChev);
  if (chevMask > 0.001) {
    [r, g, b, a] = blendPixel(r, g, b, a, 0.0, 1.0, 0.533, chevMask);
  }

  const dUnder = distToSegment(x, y, 0.16, 0.24, 0.34, 0.24) - 0.042;
  const underMask = 1 - smoothstep(-aa, aa, dUnder);
  if (underMask > 0.001) {
    [r, g, b, a] = blendPixel(r, g, b, a, 0.22, 0.74, 0.97, underMask);
  }

  // Optional circular mask (for Android round icon)
  if (opts.roundMask) {
    const circleDist = Math.hypot(nx, ny) - 0.98;
    const circleMask = 1 - smoothstep(-2.0 / pxWidth, 2.0 / pxWidth, circleDist);
    a *= circleMask;
  }

  return [
    Math.round(clamp01(r) * 255),
    Math.round(clamp01(g) * 255),
    Math.round(clamp01(b) * 255),
    Math.round(clamp01(a) * 255)
  ];
}

function renderPNG(width, height, opts = {}) {
  const buf = Buffer.alloc(width * height * 4);
  const minDim = Math.min(width, height);
  const scale = opts.scale || 1.0;
  const bg = opts.bg;
  // Fast fill when pixel lies cleanly outside emblem bounding box
  const bound = scale * 0.96;

  // 2x2 jittered grid supersampling for ultra-clean vector edges
  const offsets = [
    [-0.25, -0.25],
    [0.25, -0.25],
    [-0.25, 0.25],
    [0.25, 0.25]
  ];

  for (let py = 0; py < height; py++) {
    const cy = ((py + 0.5) - height / 2) / (minDim / 2);
    const yOut = Math.abs(cy) > bound;
    for (let px = 0; px < width; px++) {
      const idx = (py * width + px) * 4;
      const cx = ((px + 0.5) - width / 2) / (minDim / 2);
      if (yOut || Math.abs(cx) > bound) {
        if (bg && (!opts.roundMask || Math.hypot(cx, cy) < 0.96)) {
          buf[idx] = bg[0];
          buf[idx + 1] = bg[1];
          buf[idx + 2] = bg[2];
          buf[idx + 3] = bg[3] ?? 255;
        }
        continue;
      }

      let accR = 0, accG = 0, accB = 0, accA = 0;
      for (const [ox, oy] of offsets) {
        const nx = ((px + 0.5 + ox) - width / 2) / (minDim / 2);
        const ny = ((py + 0.5 + oy) - height / 2) / (minDim / 2);
        const [sr, sg, sb, sa] = sampleEmblem(nx, ny, minDim, opts);
        accR += sr * sa;
        accG += sg * sa;
        accB += sb * sa;
        accA += sa;
      }
      const avgA = accA / 4;
      if (avgA > 0) {
        buf[idx] = Math.round(accR / accA);
        buf[idx + 1] = Math.round(accG / accA);
        buf[idx + 2] = Math.round(accB / accA);
        buf[idx + 3] = Math.round(avgA);
      }
    }
  }
  return encodePNG(width, height, buf);
}

console.log('[Icons] Generating GhostStack Security Emblem assets...');

// 1. Desktop / Electron / Website PNGs (512x512 transparent badge with subtle margin)
const icon512 = renderPNG(512, 512, { scale: 0.9 });
fs.mkdirSync(BUILD_DIR, { recursive: true });
fs.mkdirSync(RES_DIR, { recursive: true });
fs.mkdirSync(WEB_ASSETS, { recursive: true });

fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), icon512);
fs.writeFileSync(path.join(RES_DIR, 'icon.png'), icon512);
fs.writeFileSync(path.join(WEB_ASSETS, 'icon.png'), icon512);
fs.writeFileSync(path.join(ROOT, 'src', 'renderer', 'src', 'assets', 'logo.png'), icon512);
fs.writeFileSync(path.join(ROOT, 'Android', 'src', 'assets', 'logo.png'), icon512);

// 2. Windows Multi-Size ICO (16, 32, 48, 64, 128, 256)
const icoSizes = [16, 32, 48, 64, 128, 256];
const icoEntries = icoSizes.map((s) => ({
  size: s,
  pngBuffer: renderPNG(s, s, { scale: s <= 32 ? 0.96 : 0.9 })
}));
const icoBuf = encodeICO(icoEntries);
fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), icoBuf);
fs.writeFileSync(path.join(WEB_ASSETS, 'favicon.ico'), icoBuf);

// 3. Crisp SVG version for Website / Docs
const svgLogo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200">
  <polygon points="0,-78 42,-70 64,-50 58,12 34,54 0,80 -34,54 -58,12 -64,-50 -42,-70"
    fill="#070c12" stroke="#00ff88" stroke-width="6.5" stroke-linejoin="miter"
    clip-path="polygon(-62,25 14,-53 80,-53 80,90 -80,90)"/>
  <g transform="translate(-5,-5)">
    <polygon points="0,-78 42,-70 64,-50 58,12 34,54 0,80 -34,54 -58,12 -64,-50 -42,-70"
      fill="#091522" stroke="#38bdf8" stroke-width="6.5" stroke-linejoin="miter"
      clip-path="polygon(-80,-85 18,-85 -68,5 -80,5)"/>
  </g>
  <polyline points="-10,-8 11,8 -10,24" fill="none" stroke="#00ff88" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
  <line x1="16" y1="24" x2="34" y2="24" stroke="#38bdf8" stroke-width="8.5" stroke-linecap="round"/>
</svg>\n`;
fs.writeFileSync(path.join(WEB_ASSETS, 'logo.svg'), svgLogo, 'utf8');

// 4. Android Launcher Icons (all densities)
const mipmaps = [
  ['mipmap-mdpi', 48],
  ['mipmap-hdpi', 72],
  ['mipmap-xhdpi', 96],
  ['mipmap-xxhdpi', 144],
  ['mipmap-xxxhdpi', 192]
];
for (const [folder, size] of mipmaps) {
  const dir = path.join(ANDROID_RES, folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), renderPNG(size, size, { scale: 0.65 }));
  fs.writeFileSync(path.join(dir, 'ic_launcher.png'), renderPNG(size, size, { scale: 0.72, bg: [4, 6, 8, 255] }));
  fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), renderPNG(size, size, { scale: 0.72, bg: [4, 6, 8, 255], roundMask: true }));
}

// 5. Android Splash Screens (dark #040608 tactical backdrop + sharp centered emblem)
const splashes = [
  ['drawable/splash.png', 512, 512],
  ['drawable-port-mdpi/splash.png', 320, 480],
  ['drawable-port-hdpi/splash.png', 480, 800],
  ['drawable-port-xhdpi/splash.png', 720, 1280],
  ['drawable-port-xxhdpi/splash.png', 960, 1600],
  ['drawable-port-xxxhdpi/splash.png', 1280, 1920],
  ['drawable-land-mdpi/splash.png', 480, 320],
  ['drawable-land-hdpi/splash.png', 800, 480],
  ['drawable-land-xhdpi/splash.png', 1280, 720],
  ['drawable-land-xxhdpi/splash.png', 1600, 960],
  ['drawable-land-xxxhdpi/splash.png', 1920, 1280]
];
for (const [rel, w, h] of splashes) {
  const outPath = path.join(ANDROID_RES, rel);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, renderPNG(w, h, { scale: 0.34, bg: [4, 6, 8, 255] }));
}

console.log('[Icons] Generated desktop, website, and Android security icons successfully.');
