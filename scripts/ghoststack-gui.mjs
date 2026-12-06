import http from 'node:http';
import http2 from 'node:http2';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec, execSync, execFile, execFileSync } from 'node:child_process';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CANDIDATE_PORTS = [18080, 8088, 8089, 8090, 8080];
const HOST = '127.0.0.1';
const HTML_FILE = path.join(__dirname, 'ghoststack-gui.html');

// Ephemeral per-session Edge HUD directory (wiped cleanly on exit — zero disk trace)
let ephemeralProfileDir = null;

// Application State (Strictly Zero-Telemetry / Zero-Log)
const state = {
  running: true,
  port: 18080,
  anonymityMode: 'turbo', // 'turbo' (Direct DoH + Fast SplitCast) | 'tor' (Fail-Closed SOCKS5h Tor)
  socksPort: 9050,
  torDetected: false,
  torDetectedPort: null,
  dohProvider: 'mullvad_adblock', // mullvad_adblock | cloudflare | quad9 | adguard | google
  splitDelay: 2, // ms (TCP_NODELAY micro-gap for maximum speed; configurable up to 150ms)
  splitSize: 1, // 1 | 2 bytes
  blockTrackers: true,
  stripTrackingHeaders: true,
  startTime: Date.now(),
  totalRequests: 0,
  totalBypassed: 0,
  trackersBlocked: 0,
  activeTunnels: 0,
  lastDohMs: 0,
  dnsCache: new Map() // domain -> { ip, expiresAt }
};

// ── 1. Zero-Log Tracker / Telemetry Domain Shield ────────────────────────────
const TRACKER_DOMAINS = new Set([
  'google-analytics.com', 'ssl.google-analytics.com', 'www.google-analytics.com',
  'googletagmanager.com', 'www.googletagmanager.com', 'doubleclick.net',
  'adservice.google.com', 'googlesyndication.com', 'googleadservices.com',
  'pagead2.googlesyndication.com', 'analytics.google.com',
  'connect.facebook.net', 'pixel.facebook.com', 'an.facebook.com',
  'analytics.twitter.com', 'ads-twitter.com', 'ads-api.twitter.com',
  'analytics.tiktok.com', 'business-api.tiktok.com',
  'scorecardresearch.com', 'quantserve.com', 'criteo.com', 'outbrain.com',
  'taboola.com', 'moatads.com', 'adsafeprotected.com', 'rubiconproject.com',
  'pubmatic.com', 'openx.net', 'casalemedia.com', 'demdex.net', 'rlcdn.com',
  'hotjar.com', 'static.hotjar.com', 'mixpanel.com', 'api.mixpanel.com',
  'segment.io', 'api.segment.io', 'cdn.segment.com', 'amplitude.com', 'api.amplitude.com',
  'fullstory.com', 'rs.fullstory.com', 'newrelic.com', 'bam.nr-data.net',
  'sentry.io', 'browser.sentry-cdn.com', 'clarity.ms', 'www.clarity.ms',
  'cookiebot.com', 'onetrust.com', 'cdn.cookielaw.org', 'trustarc.com',
  'coinhive.com', 'coin-hive.com', 'cryptoloot.pro', 'app-measurement.com',
  'browser-intake-datadoghq.com', 'bugsnag.com', 'rollbar.com', 'logrocket.io',
  'ghost-relay-1.ghostbrowser.workers.dev', 'ghost-relay-2.ghostbrowser.workers.dev',
  'ghost-relay-3.ghostbrowser.workers.dev'
]);

const TRACKING_PARAMS = new Set([
  'gclid', 'dclid', 'gclsrc', '_gl', 'wbraid', 'gbraid',
  'fbclid', 'igshid', 'twclid', 'ttclid', 'msclkid', 'yclid',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
  'mc_eid', 'mc_cid', '_hsenc', '_hsmi', '__hssc', '__hstc', 'mkt_tok',
  'pk_campaign', 'pk_kwd', 'pk_source', 'pk_medium', 'click_id', 'clickid'
]);

function isTrackerDomain(hostname) {
  if (!state.blockTrackers || !hostname) return false;
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (TRACKER_DOMAINS.has(host)) return true;
  let idx = host.indexOf('.');
  while (idx !== -1) {
    const parent = host.slice(idx + 1);
    if (TRACKER_DOMAINS.has(parent)) return true;
    idx = host.indexOf('.', idx + 1);
  }
  return false;
}

function stripTrackingFromUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    let changed = false;
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        u.searchParams.delete(key);
        changed = true;
      }
    }
    return changed ? u.toString() : rawUrl;
  } catch {
    return rawUrl;
  }
}

// ── 2. High-Speed RFC 8484 Wire-Format HTTP/2 DoH Resolver ───────────────────
// Direct Anycast IPs prevent OS DNS bootstrap leaks and query-string inspection.
const DOH_ENDPOINTS = {
  mullvad_adblock: { ip: '194.242.2.3', host: 'adblock.dns.mullvad.net', path: '/dns-query' },
  cloudflare: { ip: '1.1.1.1', host: '1.1.1.1', path: '/dns-query' },
  quad9: { ip: '9.9.9.9', host: '9.9.9.9', path: '/dns-query' },
  adguard: { ip: '94.140.14.14', host: '94.140.14.14', path: '/dns-query' },
  google: { ip: '8.8.8.8', host: '8.8.8.8', path: '/dns-query' }
};

const h2Pool = new Map(); // providerKey -> http2.ClientHttp2Session
const inFlightDns = new Map(); // domain -> Promise<string>

function buildDnsWireQuery(domain) {
  const labels = domain.split('.').filter(Boolean);
  const parts = [
    // Randomize transaction ID = 0x0000 per RFC 8484 caching best practice; RD=1, QDCOUNT=1
    Buffer.from([0x00, 0x00, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])
  ];
  for (const label of labels) {
    const b = Buffer.from(label, 'ascii');
    if (b.length === 0 || b.length > 63) continue;
    parts.push(Buffer.from([b.length]), b);
  }
  parts.push(Buffer.from([0x00, 0x00, 0x01, 0x00, 0x01])); // QTYPE=A (1), QCLASS=IN (1)
  return Buffer.concat(parts);
}

function parseDnsWireResponse(buf) {
  if (!buf || buf.length < 12) return null;
  const rcode = buf[3] & 0x0f;
  if (rcode !== 0) return null;
  const qdcount = buf.readUInt16BE(4);
  const ancount = buf.readUInt16BE(6);
  let offset = 12;

  for (let i = 0; i < qdcount && offset < buf.length; i++) {
    while (offset < buf.length && buf[offset] !== 0) {
      if ((buf[offset] & 0xc0) === 0xc0) {
        offset += 2;
        break;
      }
      offset += buf[offset] + 1;
    }
    if (offset < buf.length && buf[offset] === 0) offset += 1;
    offset += 4;
  }

  for (let i = 0; i < ancount && offset + 12 <= buf.length; i++) {
    if ((buf[offset] & 0xc0) === 0xc0) {
      offset += 2;
    } else {
      while (offset < buf.length && buf[offset] !== 0) {
        if ((buf[offset] & 0xc0) === 0xc0) {
          offset += 2;
          break;
        }
        offset += buf[offset] + 1;
      }
      if (offset < buf.length && buf[offset] === 0) offset++;
    }
    if (offset + 10 > buf.length) break;
    const rtype = buf.readUInt16BE(offset);
    const ttl = buf.readUInt32BE(offset + 4);
    const rdlen = buf.readUInt16BE(offset + 8);
    offset += 10;
    if (rtype === 1 && rdlen === 4 && offset + 4 <= buf.length) {
      const ip = `${buf[offset]}.${buf[offset + 1]}.${buf[offset + 2]}.${buf[offset + 3]}`;
      return { ip, ttl };
    }
    offset += rdlen;
  }
  return null;
}

function getH2Session(providerKey) {
  const existing = h2Pool.get(providerKey);
  if (existing && !existing.closed && !existing.destroyed) {
    return existing;
  }
  const ep = DOH_ENDPOINTS[providerKey] || DOH_ENDPOINTS.cloudflare;
  const client = http2.connect(`https://${ep.ip}`, {
    servername: net.isIP(ep.host) ? undefined : ep.host,
    rejectUnauthorized: true
  });
  client.on('error', () => {
    if (h2Pool.get(providerKey) === client) h2Pool.delete(providerKey);
    client.destroy();
  });
  client.on('close', () => {
    if (h2Pool.get(providerKey) === client) h2Pool.delete(providerKey);
  });
  h2Pool.set(providerKey, client);
  return client;
}

function queryWireDoH(domain, providerKey, timeoutMs = 1800) {
  return new Promise((resolve) => {
    const ep = DOH_ENDPOINTS[providerKey] || DOH_ENDPOINTS.cloudflare;
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };

    const timer = setTimeout(() => done(null), timeoutMs);

    try {
      const client = getH2Session(providerKey);
      const wireBody = buildDnsWireQuery(domain);
      const req = client.request({
        ':method': 'POST',
        ':authority': ep.host,
        ':path': ep.path,
        'content-type': 'application/dns-message',
        'accept': 'application/dns-message',
        'content-length': wireBody.length
      });

      const chunks = [];
      req.on('response', (headers) => {
        if (headers[':status'] !== 200) {
          req.close();
          done(null);
          return;
        }
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const parsed = parseDnsWireResponse(Buffer.concat(chunks));
          done(parsed);
        });
      });

      req.on('error', () => done(null));
      req.write(wireBody);
      req.end();
    } catch {
      done(null);
    }
  });
}

async function resolveDoH(domain) {
  if (net.isIP(domain)) return domain;

  const cached = state.dnsCache.get(domain);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.ip;
  }

  // Coalesce concurrent requests for the same domain
  const activePromise = inFlightDns.get(domain);
  if (activePromise) return activePromise;

  const promise = (async () => {
    const t0 = Date.now();
    const primary = DOH_ENDPOINTS[state.dohProvider] ? state.dohProvider : 'mullvad_adblock';
    const secondary = primary === 'cloudflare' ? 'quad9' : 'cloudflare';

    // Hedged race: start primary immediately; if >150ms passes, race fast secondary too
    let result = await new Promise((resolve) => {
      let done = false;
      let secStarted = false;
      let pending = 2;

      const finish = (res) => {
        if (done) return;
        if (res && res.ip) {
          done = true;
          clearTimeout(hedgeTimer);
          resolve(res);
          return;
        }
        pending--;
        if (!secStarted) {
          clearTimeout(hedgeTimer);
          secStarted = true;
          queryWireDoH(domain, secondary, 1800).then(finish);
          return;
        }
        if (pending <= 0) {
          done = true;
          resolve(null);
        }
      };

      const hedgeTimer = setTimeout(() => {
        if (!done && !secStarted) {
          secStarted = true;
          queryWireDoH(domain, secondary, 1800).then(finish);
        }
      }, 150);

      queryWireDoH(domain, primary, 1800).then(finish);
    });

    if (result && result.ip) {
      state.lastDohMs = Date.now() - t0;
      const ttlMs = Math.max(30_000, Math.min(600_000, (result.ttl || 300) * 1000));
      if (state.dnsCache.size > 2000) {
        const oldestKey = state.dnsCache.keys().next().value;
        if (oldestKey) state.dnsCache.delete(oldestKey);
      }
      state.dnsCache.set(domain, { ip: result.ip, expiresAt: Date.now() + ttlMs });
      return result.ip;
    }

    return domain;
  })().finally(() => {
    inFlightDns.delete(domain);
  });

  inFlightDns.set(domain, promise);
  return promise;
}

// ── 3. Pure Node.js Fail-Closed Tor / SOCKS5h Anonymity Connector ─────────────
function probePortOpen(port, host = '127.0.0.1', timeoutMs = 250) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host });
    const timer = setTimeout(() => { s.destroy(); resolve(false); }, timeoutMs);
    s.once('connect', () => { clearTimeout(timer); s.destroy(); resolve(true); });
    s.once('error', () => { clearTimeout(timer); resolve(false); });
  });
}

async function detectTorSocks() {
  const candidates = [...new Set([state.socksPort, 9050, 9150, 19051])].filter(p => p > 0);
  for (const p of candidates) {
    if (await probePortOpen(p)) {
      state.torDetected = true;
      state.torDetectedPort = p;
      return p;
    }
  }
  state.torDetected = false;
  state.torDetectedPort = null;
  return null;
}

/**
 * Connect through a SOCKS5 proxy using ATYP=0x03 (domain name resolved remotely
 * by the Tor exit node — guarantees ZERO local DNS leaks).
 */
function connectViaSocks5h(targetHost, targetPort, socksHost = '127.0.0.1', socksPort = 9050) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host: socksHost, port: socksPort });
    sock.setNoDelay(true);

    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error('SOCKS5 handshake timeout'));
    }, 10_000);

    const fail = (err) => {
      clearTimeout(timer);
      sock.destroy();
      reject(err);
    };

    sock.once('error', fail);

    let step = 0; // 0 = auth greeting sent, 1 = connect request sent
    let buf = Buffer.alloc(0);

    sock.once('connect', () => {
      // SOCKS5 Greeting: VER=5, NMETHODS=1, NO AUTH=0
      sock.write(Buffer.from([0x05, 0x01, 0x00]));
    });

    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (step === 0) {
        if (buf.length < 2) return;
        if (buf[0] !== 0x05 || buf[1] !== 0x00) {
          sock.off('data', onData);
          return fail(new Error('SOCKS5 authentication rejected'));
        }
        buf = buf.subarray(2);
        step = 1;

        const hostBuf = Buffer.from(targetHost, 'utf8');
        if (hostBuf.length > 255) {
          sock.off('data', onData);
          return fail(new Error('Hostname too long for SOCKS5'));
        }
        const portBuf = Buffer.alloc(2);
        portBuf.writeUInt16BE(targetPort, 0);
        // VER=5, CMD=CONNECT(1), RSV=0, ATYP=DOMAINNAME(3), LEN, HOST, PORT
        const req = Buffer.concat([
          Buffer.from([0x05, 0x01, 0x00, 0x03, hostBuf.length]),
          hostBuf,
          portBuf
        ]);
        sock.write(req);
      }

      if (step === 1) {
        if (buf.length < 4) return;
        const atyp = buf[3];
        let expectedLen = 4;
        if (atyp === 0x01) expectedLen = 4 + 4 + 2;
        else if (atyp === 0x04) expectedLen = 4 + 16 + 2;
        else if (atyp === 0x03) {
          if (buf.length < 5) return;
          expectedLen = 5 + buf[4] + 2;
        }
        if (buf.length < expectedLen) return;

        if (buf[0] !== 0x05 || buf[1] !== 0x00) {
          sock.off('data', onData);
          return fail(new Error(`SOCKS5 connect failed (code ${buf[1]})`));
        }

        sock.off('data', onData);
        sock.off('error', fail);
        clearTimeout(timer);
        resolve(sock);
      }
    };

    sock.on('data', onData);
  });
}

// ── 4. Cross-Platform System Proxy Configuration (Non-Blocking for Max Speed) ─
function commandExists(cmd) {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function runCmd(bin, args, syncMode = false) {
  if (syncMode) {
    try { execFileSync(bin, args, { stdio: 'ignore' }); } catch {}
  } else {
    execFile(bin, args, () => {});
  }
}

function setWindowsProxy(enable, port = state.port, syncWinInet = false) {
  try {
    const val = enable ? 1 : 0;
    const serverVal = enable ? `${HOST}:${port}` : '';
    const overrideVal = '<-loopback>;*.local;127.0.0.1;localhost';

    execSync(
      `reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /f /v ProxyEnable /t REG_DWORD /d ${val}`,
      { stdio: 'ignore' }
    );
    execSync(
      `reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /f /v ProxyServer /t REG_SZ /d "${serverVal}"`,
      { stdio: 'ignore' }
    );
    execSync(
      `reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /f /v ProxyOverride /t REG_SZ /d "${overrideVal}"`,
      { stdio: 'ignore' }
    );

    const refreshCmd = `powershell -NoProfile -Command "$sig = '[DllImport(\\"wininet.dll\\")] public static extern bool InternetSetOption(IntPtr h, int o, IntPtr b, int l);'; $type = Add-Type -MemberDefinition $sig -Name WProxy -PassThru -ErrorAction SilentlyContinue; if ($type) { $type::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0); $type::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0) }"`;
    if (syncWinInet) {
      try { execSync(refreshCmd, { stdio: 'ignore' }); } catch {}
    } else {
      // Async WinINet refresh removes 1.5-2.5s startup & toggle UI freeze
      exec(refreshCmd, { windowsHide: true }, () => {});
    }
  } catch (err) {
    console.warn('[GhostStack] Proxy registry error:', err.message);
  }
}

let linuxHintShown = false;
function setLinuxProxy(enable, port = state.port, syncMode = false) {
  let configured = false;

  if (commandExists('gsettings')) {
    configured = true;
    if (enable) {
      runCmd('gsettings', ['set', 'org.gnome.system.proxy', 'mode', 'manual'], syncMode);
      runCmd('gsettings', ['set', 'org.gnome.system.proxy.http', 'host', HOST], syncMode);
      runCmd('gsettings', ['set', 'org.gnome.system.proxy.http', 'port', String(port)], syncMode);
      runCmd('gsettings', ['set', 'org.gnome.system.proxy.https', 'host', HOST], syncMode);
      runCmd('gsettings', ['set', 'org.gnome.system.proxy.https', 'port', String(port)], syncMode);
      runCmd('gsettings', ['set', 'org.gnome.system.proxy', 'ignore-hosts', "['localhost', '127.0.0.0/8', '::1', '*.local']"], syncMode);
    } else {
      runCmd('gsettings', ['set', 'org.gnome.system.proxy', 'mode', 'none'], syncMode);
    }
  }

  const kwrite = commandExists('kwriteconfig6') ? 'kwriteconfig6' : (commandExists('kwriteconfig5') ? 'kwriteconfig5' : null);
  if (kwrite) {
    configured = true;
    const kfile = path.join(os.homedir(), '.config', 'kioslaverc');
    if (enable) {
      runCmd(kwrite, ['--file', kfile, '--group', 'Proxy Settings', '--key', 'ProxyType', '1'], syncMode);
      runCmd(kwrite, ['--file', kfile, '--group', 'Proxy Settings', '--key', 'httpProxy', `http://${HOST} ${port}`], syncMode);
      runCmd(kwrite, ['--file', kfile, '--group', 'Proxy Settings', '--key', 'httpsProxy', `http://${HOST} ${port}`], syncMode);
      runCmd(kwrite, ['--file', kfile, '--group', 'Proxy Settings', '--key', 'NoProxyFor', 'localhost,127.0.0.0/8,::1,*.local'], syncMode);
    } else {
      runCmd(kwrite, ['--file', kfile, '--group', 'Proxy Settings', '--key', 'ProxyType', '0'], syncMode);
    }
    if (commandExists('dbus-send')) {
      runCmd('dbus-send', ['--type=signal', '/KIO/Scheduler', 'org.kde.KIO.Scheduler.reparseSlaveConfiguration', 'string:'], syncMode);
    }
  }

  if (!configured && enable && !linuxHintShown) {
    linuxHintShown = true;
    console.log(`[GhostStack Shield] Set HTTP_PROXY=http://${HOST}:${port} HTTPS_PROXY=http://${HOST}:${port} for CLI/WM apps.`);
  }
}

function setSystemProxy(enable, port = state.port, syncMode = false) {
  if (process.platform === 'win32') {
    setWindowsProxy(enable, port, syncMode);
  } else if (process.platform === 'linux') {
    setLinuxProxy(enable, port, syncMode);
  }
}

// ── 5. HTTP Server (Proxy + Zero-Log Dashboard + API) ─────────────────────────
const server = http.createServer((req, res) => {
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url, `http://${req.headers.host || HOST}`);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const isLocalDashboard =
    !req.url.startsWith('http://') &&
    (parsedUrl.hostname === HOST || parsedUrl.hostname === 'localhost');

  // Local HUD endpoints
  if (isLocalDashboard) {
    if (parsedUrl.pathname === '/' || parsedUrl.pathname === '/gui') {
      try {
        const html = fs.readFileSync(HTML_FILE, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
        return;
      } catch {
        res.writeHead(500);
        res.end('Failed to load GUI HTML');
        return;
      }
    }

    if (parsedUrl.pathname === '/api/status' && req.method === 'GET') {
      detectTorSocks().then(() => {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({
          running: state.running,
          port: state.port,
          anonymityMode: state.anonymityMode,
          socksPort: state.socksPort,
          torDetected: state.torDetected,
          torDetectedPort: state.torDetectedPort,
          dohProvider: state.dohProvider,
          splitDelay: state.splitDelay,
          splitSize: state.splitSize,
          blockTrackers: state.blockTrackers,
          stripTrackingHeaders: state.stripTrackingHeaders,
          uptimeSeconds: Math.floor((Date.now() - state.startTime) / 1000),
          totalRequests: state.totalRequests,
          totalBypassed: state.totalBypassed,
          trackersBlocked: state.trackersBlocked,
          activeTunnels: state.activeTunnels,
          dnsCacheCount: state.dnsCache.size,
          lastDohMs: state.lastDohMs
        }));
      });
      return;
    }

    if (parsedUrl.pathname === '/api/toggle' && req.method === 'POST') {
      state.running = !state.running;
      setSystemProxy(state.running, state.port);
      broadcastStats();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ running: state.running }));
      return;
    }

    if (parsedUrl.pathname === '/api/flush-dns' && req.method === 'POST') {
      state.dnsCache.clear();
      broadcastStats();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ flushed: true }));
      return;
    }

    if (parsedUrl.pathname === '/api/settings' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', async () => {
        try {
          const payload = JSON.parse(body);
          if (payload.dohProvider && DOH_ENDPOINTS[payload.dohProvider]) {
            state.dohProvider = payload.dohProvider;
            state.dnsCache.clear(); // Flush cache when changing DNS provider
          }
          if (typeof payload.splitDelay === 'number') {
            state.splitDelay = Math.max(0, Math.min(150, payload.splitDelay));
          }
          if (payload.splitSize === 1 || payload.splitSize === 2) {
            state.splitSize = payload.splitSize;
          }
          if (payload.anonymityMode === 'turbo' || payload.anonymityMode === 'tor') {
            state.anonymityMode = payload.anonymityMode;
          }
          if (typeof payload.socksPort === 'number' && payload.socksPort > 0 && payload.socksPort <= 65535) {
            state.socksPort = payload.socksPort;
          }
          if (typeof payload.blockTrackers === 'boolean') {
            state.blockTrackers = payload.blockTrackers;
          }
          if (typeof payload.stripTrackingHeaders === 'boolean') {
            state.stripTrackingHeaders = payload.stripTrackingHeaders;
          }
          await detectTorSocks();
          broadcastStats();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            success: true,
            torDetected: state.torDetected,
            torDetectedPort: state.torDetectedPort
          }));
        } catch {
          res.writeHead(400);
          res.end('Invalid JSON');
        }
      });
      return;
    }

    if (parsedUrl.pathname === '/api/diagnose' && req.method === 'POST') {
      (async () => {
        try {
          const torPort = await detectTorSocks();
          if (state.anonymityMode === 'tor') {
            const usePort = torPort || state.socksPort;
            const t0 = Date.now();
            const sock = await connectViaSocks5h('1.1.1.1', 443, '127.0.0.1', usePort);
            const torLatency = Date.now() - t0;
            sock.destroy();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              ok: true,
              mode: 'tor',
              torPort: usePort,
              connectLatency: torLatency,
              dohLatency: 0,
              provider: 'Tor SOCKS5h Exit DNS'
            }));
            return;
          }

          const t0 = Date.now();
          const result = await queryWireDoH('example.com', state.dohProvider, 2500);
          const dohLatency = Date.now() - t0;
          if (!result || !result.ip) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, dohLatency, error: 'DoH endpoint unreachable', provider: state.dohProvider }));
            return;
          }
          const t1 = Date.now();
          const sock = net.connect(443, result.ip, () => {
            const connectLatency = Date.now() - t1;
            sock.destroy();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              ok: true,
              mode: 'turbo',
              dohLatency,
              connectLatency,
              provider: state.dohProvider,
              splitDelay: state.splitDelay,
              splitSize: state.splitSize
            }));
          });
          sock.setTimeout(3000, () => {
            sock.destroy();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, dohLatency, error: 'TCP test timeout', provider: state.dohProvider }));
          });
          sock.on('error', (err) => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, dohLatency, error: err.message, provider: state.dohProvider }));
          });
        } catch (err) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: err.message }));
        }
      })();
      return;
    }
  }

  // Plain HTTP Proxy Forwarding (with tracker blocking & privacy header hardening)
  try {
    const cleanHref = state.stripTrackingHeaders ? stripTrackingFromUrl(req.url) : req.url;
    const targetUrl = new URL(cleanHref);

    if (isTrackerDomain(targetUrl.hostname)) {
      state.trackersBlocked++;
      broadcastStats();
      res.writeHead(204, { 'Content-Length': '0' });
      res.end();
      return;
    }

    // In fail-closed Tor mode, block direct plaintext HTTP forwarding (force SOCKS5 / HTTPS)
    if (state.running && state.anonymityMode === 'tor') {
      res.writeHead(426, { 'Content-Type': 'text/plain' });
      res.end('GhostStack Tor Mode: Plaintext unproxied HTTP blocked to protect anonymity.');
      return;
    }

    const sanitizedHeaders = { ...req.headers };
    if (state.stripTrackingHeaders) {
      delete sanitizedHeaders['x-client-data'];
      delete sanitizedHeaders['x-forwarded-for'];
      delete sanitizedHeaders['via'];
      sanitizedHeaders['sec-gpc'] = '1';
      if (sanitizedHeaders['referer']) {
        try {
          const refOrigin = new URL(sanitizedHeaders['referer']).origin;
          if (refOrigin !== targetUrl.origin) sanitizedHeaders['referer'] = refOrigin + '/';
        } catch {
          delete sanitizedHeaders['referer'];
        }
      }
    }

    const options = {
      hostname: targetUrl.hostname,
      port: targetUrl.port || 80,
      path: targetUrl.pathname + targetUrl.search,
      method: req.method,
      headers: sanitizedHeaders
    };

    const proxyReq = http.request(options, (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
      proxyRes.pipe(res);
    });

    proxyReq.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end('Bad Gateway');
    });

    req.pipe(proxyReq);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
  }
});

// ── 6. HTTPS CONNECT Proxy (Turbo SplitCast OR Fail-Closed Tor SOCKS5h) ───────
server.on('connect', async (req, clientSocket, head) => {
  const rawUrl = req.url || '';
  const lastColon = rawUrl.lastIndexOf(':');
  const domain = (lastColon !== -1 ? rawUrl.slice(0, lastColon) : rawUrl).replace(/^\[|\]$/g, '');
  const port = parseInt((lastColon !== -1 ? rawUrl.slice(lastColon + 1) : '443') || '443', 10);

  if (!domain) {
    clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return;
  }

  clientSocket.setNoDelay(true);
  state.totalRequests++;

  // Internal loopback handling
  if (domain === 'localhost' || domain === '127.0.0.1') {
    const localSocket = net.connect(port, domain, () => {
      localSocket.setNoDelay(true);
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) localSocket.write(head);
      clientSocket.pipe(localSocket);
      localSocket.pipe(clientSocket);
    });
    localSocket.on('error', () => clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'));
    return;
  }

  // Proxy-level zero-latency tracker & telemetry blocker
  if (state.running && isTrackerDomain(domain)) {
    state.trackersBlocked++;
    broadcastStats();
    clientSocket.end('HTTP/1.1 403 Blocked by GhostStack Privacy\r\n\r\n');
    return;
  }

  // If shield is paused, direct transparent tunnel
  if (!state.running) {
    const passSocket = net.connect(port, domain, () => {
      passSocket.setNoDelay(true);
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) passSocket.write(head);
      clientSocket.pipe(passSocket);
      passSocket.pipe(clientSocket);
    });
    passSocket.on('error', () => clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'));
    return;
  }

  // Mode A: True IP Anonymity via Fail-Closed SOCKS5h (Tor)
  if (state.anonymityMode === 'tor') {
    const socksPort = state.torDetectedPort || state.socksPort;
    try {
      const torSocket = await connectViaSocks5h(domain, port, '127.0.0.1', socksPort);
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      state.activeTunnels++;
      state.totalBypassed++;
      broadcastStats();

      if (head.length > 0) torSocket.write(head);
      clientSocket.pipe(torSocket);
      torSocket.pipe(clientSocket);

      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        state.activeTunnels = Math.max(0, state.activeTunnels - 1);
        broadcastStats();
        clientSocket.destroy();
        torSocket.destroy();
      };
      clientSocket.on('error', cleanup);
      torSocket.on('error', cleanup);
      clientSocket.on('close', cleanup);
      torSocket.on('close', cleanup);
    } catch {
      // FAIL-CLOSED KILL-SWITCH: Never fall back to real IP in Tor mode!
      clientSocket.end('HTTP/1.1 503 Service Unavailable (Tor Anonymity Kill-Switch)\r\n\r\n');
    }
    return;
  }

  // Mode B: Maximum Speed Turbo (Direct RFC 8484 DoH + SplitCast Micro-Fragmentation)
  const targetIp = await resolveDoH(domain);

  const serverSocket = net.connect(port, targetIp, () => {
    serverSocket.setNoDelay(true);
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');

    state.activeTunnels++;
    broadcastStats();

    if (head.length > 0) serverSocket.write(head);

    let isFirstChunk = true;
    clientSocket.on('data', (chunk) => {
      if (isFirstChunk && chunk.length > 1 && chunk[0] === 0x16) {
        isFirstChunk = false;
        state.totalBypassed++;

        const fragSize = Math.min(state.splitSize || 1, Math.floor(chunk.length / 2) || 1);
        clientSocket.pause();
        serverSocket.write(chunk.subarray(0, fragSize), () => {
          const sendRest = () => {
            if (!serverSocket.destroyed) {
              serverSocket.write(chunk.subarray(fragSize));
            }
            clientSocket.resume();
          };
          if (state.splitDelay <= 0) {
            setImmediate(sendRest);
          } else {
            setTimeout(sendRest, state.splitDelay);
          }
        });

        broadcastStats();
      } else {
        if (!serverSocket.destroyed) {
          serverSocket.write(chunk);
        }
      }
    });

    serverSocket.pipe(clientSocket);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      state.activeTunnels = Math.max(0, state.activeTunnels - 1);
      broadcastStats();
      clientSocket.destroy();
      serverSocket.destroy();
    };

    clientSocket.on('error', cleanup);
    serverSocket.on('error', cleanup);
    clientSocket.on('close', cleanup);
    serverSocket.on('close', cleanup);
  });

  serverSocket.on('error', () => {
    clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
  });
});

// ── 7. WebSocket Zero-Log Status Broadcaster (No Domains/IPs Stored/Sent) ────
const wss = new WebSocketServer({ server, path: '/ws' });
let statsTimer = null;

function broadcastStats() {
  if (statsTimer) return;
  // Coalesce high-frequency bursts (max ~10 updates/sec for smooth low-CPU HUD)
  statsTimer = setTimeout(() => {
    statsTimer = null;
    const payload = JSON.stringify({
      type: 'stats',
      data: {
        running: state.running,
        anonymityMode: state.anonymityMode,
        torDetected: state.torDetected,
        torDetectedPort: state.torDetectedPort,
        totalRequests: state.totalRequests,
        totalBypassed: state.totalBypassed,
        trackersBlocked: state.trackersBlocked,
        activeTunnels: state.activeTunnels,
        dnsCacheCount: state.dnsCache.size,
        lastDohMs: state.lastDohMs,
        uptimeSeconds: Math.floor((Date.now() - state.startTime) / 1000),
        splitSize: state.splitSize,
        splitDelay: state.splitDelay,
        dohProvider: state.dohProvider,
        blockTrackers: state.blockTrackers,
        stripTrackingHeaders: state.stripTrackingHeaders
      }
    });

    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }, 80);
}

// ── 8. Auto-Launch Ephemeral InPrivate App Window ────────────────────────────
function launchAppWindow(port = state.port) {
  if (process.env.GHOSTSTACK_NO_GUI === '1') return;
  const targetUrl = `http://${HOST}:${port}/gui`;

  if (process.platform === 'linux') {
    if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
      console.log(`[GhostStack Shield] Headless environment detected. HUD available at ${targetUrl}`);
      return;
    }
    const linuxBrowsers = ['google-chrome', 'chromium', 'chromium-browser', 'brave-browser', 'microsoft-edge', 'vivaldi'];
    const chromeBin = linuxBrowsers.find((bin) => commandExists(bin));
    if (chromeBin) {
      ephemeralProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghoststack-hud-'));
      const child = execFile(
        chromeBin,
        [
          `--app=${targetUrl}`,
          '--incognito',
          '--window-size=560,820',
          `--user-data-dir=${ephemeralProfileDir}`,
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-sync',
          '--disable-background-networking'
        ],
        (err) => {
          if (err && commandExists('xdg-open')) {
            execFile('xdg-open', [targetUrl], () => {});
          }
        }
      );
      child.on('close', () => {
        shutdown();
      });
    } else if (commandExists('xdg-open')) {
      execFile('xdg-open', [targetUrl], () => {});
    }
    return;
  }

  const edgePaths = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    path.join(process.env['LOCALAPPDATA'] || '', 'Microsoft\\Edge\\Application\\msedge.exe')
  ];

  const edgeExe = edgePaths.find((p) => p && fs.existsSync(p));

  if (edgeExe) {
    ephemeralProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghoststack-hud-'));
    const child = exec(
      `"${edgeExe}" --app="${targetUrl}" --inprivate --window-size=560,820 --user-data-dir="${ephemeralProfileDir}" --no-first-run --no-default-browser-check --disable-sync --disable-background-networking`,
      (err) => {
        if (err) {
          exec(`start "" "${targetUrl}"`);
        }
      }
    );

    child.on('close', () => {
      shutdown();
    });
  } else if (process.platform === 'win32') {
    exec(`start "" "${targetUrl}"`);
  }
}

// ── 9. Server Startup & Zero-Trace Cleanup Lifecycle ─────────────────────────
function checkPortAvailable(port, host = HOST) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => resolve(false));
    tester.once('listening', () => {
      tester.close(() => resolve(true));
    });
    tester.listen(port, host);
  });
}

async function findAvailablePort(candidates, host = HOST) {
  for (const p of candidates) {
    if (await checkPortAvailable(p, host)) return p;
  }
  return 0;
}

function wipeEphemeralData() {
  state.dnsCache.clear();
  for (const client of h2Pool.values()) {
    try { client.destroy(); } catch {}
  }
  h2Pool.clear();
  if (ephemeralProfileDir && fs.existsSync(ephemeralProfileDir)) {
    try {
      fs.rmSync(ephemeralProfileDir, { recursive: true, force: true });
    } catch {}
  }
}

let isShuttingDown = false;
function shutdown() {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log('\n[GhostStack Shield] Restoring system proxy settings & wiping ephemeral state...');
  setSystemProxy(false, state.port, true);
  wipeEphemeralData();
  try {
    server.close(() => {
      console.log('[GhostStack Shield] Exited safely with zero disk logs.');
      process.exit(0);
    });
  } catch {
    process.exit(0);
  }
  setTimeout(() => {
    wipeEphemeralData();
    process.exit(0);
  }, 1000);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('exit', () => {
  setSystemProxy(false, state.port, false);
  wipeEphemeralData();
});
process.on('uncaughtException', (err) => {
  console.error('[GhostStack Shield] Error:', err.message);
  shutdown();
});

findAvailablePort(CANDIDATE_PORTS).then(async (selectedPort) => {
  await detectTorSocks();
  server.listen(selectedPort, HOST, () => {
    const boundPort = server.address().port;
    state.port = boundPort;
    setSystemProxy(true, boundPort, false);
    console.log(`\n===============================================================`);
    console.log(`  [GhostStack Shield] Zero-Telemetry Core on http://${HOST}:${boundPort}`);
    console.log(`  DoH Engine: ${state.dohProvider} (RFC 8484 HTTP/2 Wire)`);
    console.log(`  SplitCast Speed: ${state.splitSize}B fragment @ ${state.splitDelay}ms`);
    console.log(`  Tor SOCKS5h Status: ${state.torDetected ? `Detected on :${state.torDetectedPort}` : 'Not running (Turbo Direct active)'}`);
    console.log(`===============================================================\n`);
    launchAppWindow(boundPort);
  });
}).catch((err) => {
  console.error('[GhostStack Shield] Failed to bind port:', err.message);
  shutdown();
});
