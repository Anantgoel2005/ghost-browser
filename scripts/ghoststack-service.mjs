import http from 'node:http';
import http2 from 'node:http2';
import net from 'node:net';
import { exec, execSync } from 'node:child_process';

const CANDIDATE_PORTS = [18080, 8088, 8089, 8090, 8080];
const HOST = '127.0.0.1';

const DOH_ENDPOINTS = [
  { name: 'mullvad_adblock', ip: '194.242.2.3', host: 'adblock.dns.mullvad.net', path: '/dns-query' },
  { name: 'cloudflare', ip: '1.1.1.1', host: '1.1.1.1', path: '/dns-query' },
  { name: 'quad9', ip: '9.9.9.9', host: '9.9.9.9', path: '/dns-query' }
];

const TRACKER_DOMAINS = new Set([
  'google-analytics.com', 'googletagmanager.com', 'doubleclick.net',
  'adservice.google.com', 'googlesyndication.com', 'connect.facebook.net',
  'pixel.facebook.com', 'scorecardresearch.com', 'hotjar.com', 'mixpanel.com',
  'segment.io', 'amplitude.com', 'sentry.io', 'clarity.ms'
]);

const dnsCache = new Map();
const inFlightDns = new Map();
const h2Pool = new Map();
let activePort = 18080;

function isTrackerDomain(hostname) {
  const host = (hostname || '').toLowerCase().replace(/\.$/, '');
  if (TRACKER_DOMAINS.has(host)) return true;
  let idx = host.indexOf('.');
  while (idx !== -1) {
    if (TRACKER_DOMAINS.has(host.slice(idx + 1))) return true;
    idx = host.indexOf('.', idx + 1);
  }
  return false;
}

function buildDnsWireQuery(domain) {
  const labels = domain.split('.').filter(Boolean);
  const parts = [Buffer.from([0x00, 0x00, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])];
  for (const label of labels) {
    const b = Buffer.from(label, 'ascii');
    if (b.length > 0 && b.length <= 63) parts.push(Buffer.from([b.length]), b);
  }
  parts.push(Buffer.from([0x00, 0x00, 0x01, 0x00, 0x01]));
  return Buffer.concat(parts);
}

function parseDnsWireResponse(buf) {
  if (!buf || buf.length < 12 || (buf[3] & 0x0f) !== 0) return null;
  const qdcount = buf.readUInt16BE(4);
  const ancount = buf.readUInt16BE(6);
  let offset = 12;
  for (let i = 0; i < qdcount && offset < buf.length; i++) {
    while (offset < buf.length && buf[offset] !== 0) {
      if ((buf[offset] & 0xc0) === 0xc0) { offset += 2; break; }
      offset += buf[offset] + 1;
    }
    if (offset < buf.length && buf[offset] === 0) offset++;
    offset += 4;
  }
  for (let i = 0; i < ancount && offset + 12 <= buf.length; i++) {
    if ((buf[offset] & 0xc0) === 0xc0) offset += 2;
    else {
      while (offset < buf.length && buf[offset] !== 0) {
        if ((buf[offset] & 0xc0) === 0xc0) { offset += 2; break; }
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
      return { ip: `${buf[offset]}.${buf[offset + 1]}.${buf[offset + 2]}.${buf[offset + 3]}`, ttl };
    }
    offset += rdlen;
  }
  return null;
}

function queryWire(domain, ep) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => done(null), 1800);
    try {
      let client = h2Pool.get(ep.ip);
      if (!client || client.closed || client.destroyed) {
        client = http2.connect(`https://${ep.ip}`, {
          servername: net.isIP(ep.host) ? undefined : ep.host,
          rejectUnauthorized: true
        });
        client.on('error', () => { h2Pool.delete(ep.ip); client.destroy(); });
        client.on('close', () => h2Pool.delete(ep.ip));
        h2Pool.set(ep.ip, client);
      }
      const body = buildDnsWireQuery(domain);
      const req = client.request({
        ':method': 'POST',
        ':authority': ep.host,
        ':path': ep.path,
        'content-type': 'application/dns-message',
        'accept': 'application/dns-message',
        'content-length': body.length
      });
      const chunks = [];
      req.on('response', (hdrs) => {
        if (hdrs[':status'] !== 200) { req.close(); return done(null); }
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => done(parseDnsWireResponse(Buffer.concat(chunks))));
      });
      req.on('error', () => done(null));
      req.write(body);
      req.end();
    } catch { done(null); }
  });
}

async function resolveDoH(domain) {
  if (net.isIP(domain)) return domain;
  const cached = dnsCache.get(domain);
  if (cached && Date.now() < cached.expiresAt) return cached.ip;
  if (inFlightDns.has(domain)) return inFlightDns.get(domain);

  const p = (async () => {
    try {
      const winner = await Promise.any(
        DOH_ENDPOINTS.map(async (ep) => {
          const r = await queryWire(domain, ep);
          if (!r || !r.ip) throw new Error('miss');
          return r;
        })
      );
      if (dnsCache.size > 2000) {
        const first = dnsCache.keys().next().value;
        if (first) dnsCache.delete(first);
      }
      dnsCache.set(domain, {
        ip: winner.ip,
        expiresAt: Date.now() + Math.max(30_000, Math.min(600_000, (winner.ttl || 300) * 1000))
      });
      return winner.ip;
    } catch {
      return domain;
    }
  })().finally(() => inFlightDns.delete(domain));

  inFlightDns.set(domain, p);
  return p;
}

const server = http.createServer((req, res) => {
  try {
    const parsedUrl = new URL(req.url);
    if (isTrackerDomain(parsedUrl.hostname)) {
      res.writeHead(204, { 'Content-Length': '0' });
      res.end();
      return;
    }
    const headers = { ...req.headers };
    delete headers['x-client-data'];
    delete headers['x-forwarded-for'];
    delete headers['via'];
    headers['sec-gpc'] = '1';

    const proxyReq = http.request({
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || 80,
      path: parsedUrl.pathname + parsedUrl.search,
      method: req.method,
      headers
    }, (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
      proxyRes.pipe(res);
    });
    proxyReq.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('Bad Gateway'); });
    req.pipe(proxyReq);
  } catch {
    res.writeHead(400);
    res.end('Invalid HTTP Request');
  }
});

server.on('connect', async (req, clientSocket, head) => {
  const raw = req.url || '';
  const idx = raw.lastIndexOf(':');
  const domain = (idx !== -1 ? raw.slice(0, idx) : raw).replace(/^\[|\]$/g, '');
  const port = parseInt((idx !== -1 ? raw.slice(idx + 1) : '443') || '443', 10);

  if (!domain) { clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
  clientSocket.setNoDelay(true);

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

  if (isTrackerDomain(domain)) {
    clientSocket.end('HTTP/1.1 403 Blocked by GhostStack Privacy\r\n\r\n');
    return;
  }

  const targetIp = await resolveDoH(domain);
  const serverSocket = net.connect(port, targetIp, () => {
    serverSocket.setNoDelay(true);
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head.length > 0) serverSocket.write(head);

    let isFirstChunk = true;
    clientSocket.on('data', (chunk) => {
      if (isFirstChunk && chunk.length > 1 && chunk[0] === 0x16) {
        isFirstChunk = false;
        clientSocket.pause();
        serverSocket.write(chunk.subarray(0, 1), () => {
          setTimeout(() => {
            if (!serverSocket.destroyed) serverSocket.write(chunk.subarray(1));
            clientSocket.resume();
          }, 2);
        });
      } else if (!serverSocket.destroyed) {
        serverSocket.write(chunk);
      }
    });

    serverSocket.pipe(clientSocket);
    const cleanup = () => { clientSocket.destroy(); serverSocket.destroy(); };
    clientSocket.on('error', cleanup);
    serverSocket.on('error', cleanup);
    clientSocket.on('close', cleanup);
    serverSocket.on('close', cleanup);
  });

  serverSocket.on('error', () => clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'));
});

function setWindowsProxy(enable, port = activePort, sync = false) {
  try {
    const val = enable ? 1 : 0;
    const serverVal = enable ? `${HOST}:${port}` : '';
    const overrideVal = '<-loopback>;*.local;127.0.0.1;localhost';
    execSync(`reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /f /v ProxyEnable /t REG_DWORD /d ${val}`, { stdio: 'ignore' });
    execSync(`reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /f /v ProxyServer /t REG_SZ /d "${serverVal}"`, { stdio: 'ignore' });
    execSync(`reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /f /v ProxyOverride /t REG_SZ /d "${overrideVal}"`, { stdio: 'ignore' });
    const cmd = `powershell -NoProfile -Command "$sig = '[DllImport(\\"wininet.dll\\")] public static extern bool InternetSetOption(IntPtr h, int o, IntPtr b, int l);'; $type = Add-Type -MemberDefinition $sig -Name WProxy -PassThru -ErrorAction SilentlyContinue; if ($type) { $type::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0); $type::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0) }"`;
    if (sync) { try { execSync(cmd, { stdio: 'ignore' }); } catch {} }
    else { exec(cmd, { windowsHide: true }, () => {}); }
  } catch {}
}

function checkPortAvailable(port) {
  return new Promise((resolve) => {
    const t = net.createServer();
    t.once('error', () => resolve(false));
    t.once('listening', () => t.close(() => resolve(true)));
    t.listen(port, HOST);
  });
}

async function start() {
  let chosen = 0;
  for (const p of CANDIDATE_PORTS) {
    if (await checkPortAvailable(p)) { chosen = p; break; }
  }
  server.listen(chosen, HOST, () => {
    activePort = server.address().port;
    setWindowsProxy(true, activePort, false);
    console.log(`\n===============================================================`);
    console.log(`  👻 GhostStack High-Speed Zero-Log DPI Evasion Service`);
    console.log(`  Listening: http://${HOST}:${activePort} | Zero Telemetry`);
    console.log(`  DNS: RFC 8484 HTTP/2 Race (Mullvad / Cloudflare / Quad9)`);
    console.log(`  TLS Evasion: 2ms SplitCast | Tracker Blocker: Active`);
    console.log(`  Press Ctrl + C to exit cleanly.`);
    console.log(`===============================================================\n`);
  });
}

let cleaningUp = false;
function shutdown() {
  if (cleaningUp) return;
  cleaningUp = true;
  dnsCache.clear();
  for (const c of h2Pool.values()) { try { c.destroy(); } catch {} }
  setWindowsProxy(false, activePort, true);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', shutdown);
start();
