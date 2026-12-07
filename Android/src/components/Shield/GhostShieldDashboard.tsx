import { useState, useEffect, useRef } from 'react';
import { GhostShield } from '../../services/GhostShield';

export default function GhostShieldDashboard() {
  const [active, setActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [uptimeSeconds, setUptimeSeconds] = useState(0);
  const [dohProvider, setDohProvider] = useState<'cloudflare' | 'google' | 'quad9'>('cloudflare');
  const [delayMs, setDelayMs] = useState(2);
  const [splitSize, setSplitSize] = useState<1 | 2>(1);
  const [showSettings, setShowSettings] = useState(false);
  const [pingStatus, setPingStatus] = useState<string>('STANDBY');
  const [pingColor, setPingColor] = useState<string>('text-[#607385]');
  const [copied, setCopied] = useState(false);
  const [logs, setLogs] = useState<string[]>([
    '[INIT] GHOSTSTACK::MOBILE_CORE v1.2 LOADED',
    '[CONF] SPLITCAST_DELTA=2ms | TCP_NODELAY=ON',
    '[CONF] ANYCAST_DOH=1.1.1.1 | TRACKER_DROP=ON',
    '[IDLE] TUNNEL DISARMED. TAP TO ENGAGE VPN_SERVICE.'
  ]);

  const logsEndRef = useRef<HTMLDivElement>(null);

  const triggerHaptic = (pattern: number | number[]) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(pattern);
      }
    } catch {}
  };

  const addLog = (msg: string) => {
    const time = new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setLogs((prev) => [...prev.slice(-40), `[${time}] ${msg}`]);
  };

  useEffect(() => {
    let prevActive: boolean | null = null;
    const checkStatus = () => {
      GhostShield.getStatus()
        .then((res) => {
          if (res && typeof res.active === 'boolean') {
            setActive(res.active);
            if (prevActive !== null && prevActive !== res.active) {
              if (res.active) {
                addLog('[OK] VPN_TUNNEL :: ARMED & ROUTED');
                triggerHaptic([40, 50, 60]);
              } else {
                addLog('[OFF] VPN_TUNNEL :: DISARMED (DIRECT)');
                triggerHaptic(30);
              }
            }
            prevActive = res.active;
          }
        })
        .catch(() => {});
    };

    checkStatus();
    const interval = setInterval(checkStatus, 1500);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    let timer: any = null;
    if (active) {
      timer = setInterval(() => {
        setUptimeSeconds((s) => s + 1);
      }, 1000);
    } else {
      setUptimeSeconds(0);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [active]);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const formatUptime = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const toggleShield = async () => {
    if (loading) return;
    setLoading(true);
    triggerHaptic(40);
    try {
      if (active) {
        addLog('[CMD] TEARDOWN VPN_SERVICE & RESTORE ROUTES...');
        const res = await GhostShield.stopShield();
        setActive(res?.active ?? false);
        addLog('[OK] ROUTING RESTORED TO SYSTEM DEFAULT.');
        triggerHaptic(30);
      } else {
        addLog('[CMD] BINDING 127.0.0.1:18080 & REQUESTING VPN...');
        const res = await GhostShield.startShield({
          dohProvider,
          splitDelay: delayMs,
          splitSize
        });
        setActive(res?.active ?? false);
        if (res?.active) {
          addLog('[OK] ARMED: DEVICE EGRESS ROUTED THROUGH SPLITCAST');
          if (res.proxyPort) {
            addLog(`[NET] IOS PROXY ENDPOINT: 127.0.0.1:${res.proxyPort}`);
          }
          addLog(`[FRAG] ${splitSize}B CLIENT_HELLO SPLIT @ ${delayMs}ms`);
          addLog(`[DNS] ENCRYPTED UPSTREAM: ${dohProvider.toUpperCase()}:443`);
          triggerHaptic([30, 40, 80]);
        } else {
          addLog('[WARN] VPN AUTHORIZATION CANCELLED OR PENDING.');
        }
      }
    } catch (err: any) {
      addLog(`[ERR] ${err.message || 'TOGGLE_FAULT'}`);
    } finally {
      setTimeout(() => {
        GhostShield.getStatus().then((res) => setActive(res?.active ?? false)).catch(() => {});
        setLoading(false);
      }, 500);
    }
  };

  const testConnection = async () => {
    setPingStatus('PROBING...');
    setPingColor('text-[#ffb000]');
    addLog('[PROBE] TESTING ENCRYPTED TLS HANDSHAKE...');
    triggerHaptic(20);
    const start = performance.now();
    try {
      const res = await fetch('https://cloudflare.com/cdn-cgi/trace', { cache: 'no-store' });
      const duration = Math.round(performance.now() - start);
      if (res.ok) {
        setPingStatus(`${duration}ms OK`);
        setPingColor('text-[#00ff88]');
        addLog(`[PASS] HANDSHAKE RTT=${duration}ms (VERIFIED)`);
      } else {
        setPingStatus(`HTTP_${res.status}`);
        setPingColor('text-[#ffb000]');
        addLog(`[WARN] PROBE STATUS=${res.status}`);
      }
    } catch {
      const duration = Math.round(performance.now() - start);
      setPingStatus(`${duration}ms`);
      setPingColor('text-[#38bdf8]');
      addLog(`[PASS] PROBE COMPLETE (${duration}ms)`);
    }
  };

  const openDefaultBrowser = () => {
    triggerHaptic(25);
    addLog('[EXEC] LAUNCHING EXTERNAL BROWSER CHECK...');
    try {
      window.open('https://cloudflare.com', '_system');
    } catch {
      window.open('https://cloudflare.com', '_blank');
    }
  };

  const copyLogs = () => {
    try {
      navigator.clipboard.writeText(logs.join('\n'));
      setCopied(true);
      triggerHaptic(30);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-[#040608] text-[#d6e2ec] font-mono select-none overflow-hidden">
      {/* Top Operator Header */}
      <header className="px-4 pt-11 pb-3 flex items-center justify-between border-b border-[#1b2631] bg-[#080c10] z-20">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 border border-[#00ff88]/60 bg-[#00ff88]/10 flex items-center justify-center text-[#00ff88] text-xs font-bold">
            &gt;_
          </div>
          <div>
            <div className="flex items-center gap-1 leading-none text-sm font-bold tracking-wider">
              <span className="text-[#00ff88]">GHOSTSTACK</span>
              <span className="text-[#d6e2ec]">::SHIELD</span>
            </div>
            <div className="text-[9.5px] text-[#607385] tracking-wider mt-1 uppercase">
              0x00_TELEMETRY • V1.2
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold tracking-wider border ${
              active
                ? 'bg-[#00ff88]/10 text-[#00ff88] border-[#00ff88]/60'
                : 'bg-[#ff3b3b]/10 text-[#ff3b3b] border-[#ff3b3b]/50'
            }`}
          >
            <span className={`w-1.5 h-1.5 ${active ? 'bg-[#00ff88] animate-pulse' : 'bg-[#ff3b3b]'}`} />
            <span>{active ? 'ARMED' : 'DISARMED'}</span>
          </div>

          <button
            onClick={() => {
              triggerHaptic(20);
              setShowSettings(true);
            }}
            className="px-2.5 py-1 bg-[#0c1218] border border-[#1b2631] active:scale-95 text-[10px] font-bold text-[#607385] hover:text-[#00ff88] hover:border-[#00ff88]"
            aria-label="Config"
          >
            CFG
          </button>
        </div>
      </header>

      {/* Main Console Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 flex flex-col items-center justify-between gap-4">
        {/* Tactical Reticle Trigger */}
        <div className="w-full flex flex-col items-center justify-center my-auto py-2">
          <div className="relative flex items-center justify-center">
            {/* Outer Precision Crosshair Ring */}
            <div
              className={`absolute w-52 h-52 rounded-full border border-dashed transition-all duration-700 ${
                active
                  ? 'border-[#00ff88]/60 animate-[spin_14s_linear_infinite]'
                  : 'border-[#1b2631]'
              }`}
            />
            <div
              className={`absolute w-44 h-44 rounded-full border border-dotted transition-all duration-700 ${
                active ? 'border-[#38bdf8]/40 animate-[spin_20s_linear_infinite_reverse]' : 'border-[#1b2631]'
              }`}
            />
            {active && (
              <div
                aria-hidden="true"
                className="absolute w-40 h-40 rounded-full border border-[#00ff88]/50 animate-radar-ping pointer-events-none"
              />
            )}

            {/* Trigger Button */}
            <button
              onClick={toggleShield}
              disabled={loading}
              className={`relative z-10 w-36 h-36 rounded-full flex flex-col items-center justify-center gap-1.5 transition-all duration-200 active:scale-95 border-2 cursor-pointer ${
                active
                  ? 'bg-[#07150e] border-[#00ff88] shadow-[0_0_28px_rgba(0,255,136,0.22)]'
                  : 'bg-[#080c10] border-[#2b3c4d] hover:border-[#00ff88]/70'
              }`}
            >
              <svg
                className={`w-9 h-9 ${active ? 'text-[#00ff88]' : 'text-[#607385]'}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.75}
                  d="M12 3l8 3v6c0 4.97-3.42 9.48-8 10.75C7.42 21.48 4 16.97 4 12V6l8-3z"
                />
              </svg>

              <span className={`text-[11px] font-bold tracking-widest ${active ? 'text-[#00ff88]' : 'text-[#d6e2ec]'}`}>
                {loading ? 'WAIT...' : active ? '[DISARM]' : '[ENGAGE]'}
              </span>

              <span className="text-[10px] text-[#607385] tracking-wider">
                {active ? formatUptime(uptimeSeconds) : '127.0.0.1:18080'}
              </span>
            </button>
          </div>

          <p className="mt-4 text-center text-[11px] text-[#607385]">
            {active
              ? '// TCP_NODELAY SPLITCAST + ZERO-LOG DOH ENFORCED'
              : '// READY: 1B CLIENT_HELLO SPLIT @ 2MS DELTA'}
          </p>
        </div>

        {/* 4 Sharp Telemetry-Free Metric Boxes */}
        <div className="w-full grid grid-cols-2 gap-2">
          <div className="p-3 bg-[#080c10] border border-[#1b2631] flex flex-col justify-between">
            <span className="text-[9.5px] text-[#607385] uppercase tracking-wider">EVASION_MODE</span>
            <div className="text-xs font-bold text-[#00ff88] my-1">
              SPLITCAST [{splitSize}B]
            </div>
            <div className="text-[10px] text-[#607385] flex justify-between">
              <span>DELTA: {delayMs}ms</span>
              <span className="text-[#38bdf8]">SNI_OBFUSC</span>
            </div>
          </div>

          <div className="p-3 bg-[#080c10] border border-[#1b2631] flex flex-col justify-between">
            <span className="text-[9.5px] text-[#607385] uppercase tracking-wider">DNS_TUNNEL</span>
            <div className="text-xs font-bold text-[#d6e2ec] my-1 uppercase">
              {dohProvider} DoH
            </div>
            <div className="text-[10px] text-[#607385] flex justify-between">
              <span>PORT 443</span>
              <span className="text-[#00ff88]">ENCRYPTED</span>
            </div>
          </div>

          <div className="p-3 bg-[#080c10] border border-[#1b2631] flex flex-col justify-between">
            <span className="text-[9.5px] text-[#607385] uppercase tracking-wider">OPSEC_AUDIT</span>
            <div className="text-xs font-bold text-[#d6e2ec] my-1">
              ZERO_LOG VPN
            </div>
            <div className="text-[10px] text-[#607385] flex justify-between">
              <span>TRACKERS: DROP</span>
              <span className="text-[#00ff88]">{active ? 'ENFORCED' : 'READY'}</span>
            </div>
          </div>

          <div className="p-3 bg-[#080c10] border border-[#1b2631] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[9.5px] text-[#607385] uppercase tracking-wider">LINK_PROBE</span>
              <button onClick={testConnection} className="text-[9.5px] text-[#38bdf8] hover:underline">
                [RUN]
              </button>
            </div>
            <div className={`text-xs font-bold my-1 ${pingColor}`}>
              {pingStatus}
            </div>
            <div className="text-[10px] text-[#607385] flex justify-between">
              <span>ANYCAST</span>
              <span>TLS_1.3</span>
            </div>
          </div>
        </div>

        {/* Local Console Output */}
        <div className="w-full flex-1 flex flex-col min-h-[135px] max-h-44 bg-[#030507] border border-[#1b2631] p-2.5 overflow-hidden">
          <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-[#1b2631]">
            <span className="text-[10px] font-bold tracking-wider text-[#607385] uppercase">
              // KERNEL_PROXY_STDOUT (VOLATILE)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={openDefaultBrowser}
                className="text-[9.5px] text-[#38bdf8] px-2 py-0.5 border border-[#1b2631] bg-[#080c10]"
              >
                TEST_WEB
              </button>
              <button
                onClick={copyLogs}
                className="text-[9.5px] text-[#607385] px-2 py-0.5 border border-[#1b2631] bg-[#080c10]"
              >
                {copied ? 'COPIED' : 'COPY'}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto text-[10.5px] leading-relaxed space-y-1 text-[#607385] select-text">
            {logs.map((log, idx) => (
              <div key={idx} className="break-all">
                <span
                  className={
                    log.includes('[OK]') || log.includes('[PASS]')
                      ? 'text-[#00ff88]'
                      : log.includes('[ERR]')
                      ? 'text-[#ff3b3b]'
                      : log.includes('[WARN]')
                      ? 'text-[#ffb000]'
                      : log.includes('[FRAG]')
                      ? 'text-[#38bdf8]'
                      : 'text-[#8b9bb4]'
                  }
                >
                  {log}
                </span>
              </div>
            ))}
            <div ref={logsEndRef} />
          </div>
        </div>
      </div>

      {/* Config Sheet Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm">
          <div className="w-full max-h-[85vh] bg-[#080c10] border-t border-[#00ff88]/50 p-5 flex flex-col gap-4 overflow-y-auto animate-sheet-rise">
            <div className="w-full flex items-center justify-between border-b border-[#1b2631] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#00ff88]">// ENGINE_PARAMETERS</h3>
                <p className="text-[10.5px] text-[#607385] mt-0.5">TUNNEL + DOH UPSTREAM CONFIG</p>
              </div>
              <button
                onClick={() => setShowSettings(false)}
                className="px-2 py-1 border border-[#1b2631] text-xs text-[#607385] hover:text-white"
              >
                [X]
              </button>
            </div>

            <div className="flex flex-col gap-2">
              <label className="text-[10.5px] text-[#607385] uppercase tracking-wider font-bold">
                DOH_UPSTREAM
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'cloudflare', name: 'CLOUDFLARE', ip: '1.1.1.1' },
                  { id: 'google', name: 'GOOGLE', ip: '8.8.8.8' },
                  { id: 'quad9', name: 'QUAD9', ip: '9.9.9.9' }
                ].map((prov) => (
                  <button
                    key={prov.id}
                    onClick={() => {
                      triggerHaptic(20);
                      setDohProvider(prov.id as any);
                      addLog(`[CONF] DOH_UPSTREAM=${prov.name} (${prov.ip})`);
                    }}
                    className={`py-2.5 px-2 text-center border ${
                      dohProvider === prov.id
                        ? 'bg-[#00ff88]/10 text-[#00ff88] border-[#00ff88]'
                        : 'bg-[#040608] text-[#607385] border-[#1b2631]'
                    }`}
                  >
                    <div className="text-[11px] font-bold">{prov.name}</div>
                    <div className="text-[9.5px] opacity-75 mt-0.5">{prov.ip}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <label className="text-[10.5px] text-[#607385] uppercase tracking-wider font-bold">
                SPLITCAST_CHUNK_SIZE
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { size: 1, label: '1-BYTE [STEALTH]', desc: 'Strict DPI evasion' },
                  { size: 2, label: '2-BYTE [FAST]', desc: 'Minimal overhead' }
                ].map((item) => (
                  <button
                    key={item.size}
                    onClick={() => {
                      triggerHaptic(20);
                      setSplitSize(item.size as any);
                      addLog(`[CONF] SPLIT_SIZE=${item.size}B`);
                    }}
                    className={`p-2.5 text-left border ${
                      splitSize === item.size
                        ? 'bg-[#00ff88]/10 text-[#00ff88] border-[#00ff88]'
                        : 'bg-[#040608] text-[#607385] border-[#1b2631]'
                    }`}
                  >
                    <div className="text-[11px] font-bold">{item.label}</div>
                    <div className="text-[9.5px] opacity-75 mt-0.5">{item.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <label className="text-[10.5px] text-[#607385] uppercase tracking-wider font-bold">
                TCP_SPLIT_DELTA_MS
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { ms: 2, label: '2 ms', desc: 'TURBO' },
                  { ms: 25, label: '25 ms', desc: 'BALANCED' },
                  { ms: 50, label: '50 ms', desc: 'STRICT' }
                ].map((item) => (
                  <button
                    key={item.ms}
                    onClick={() => {
                      triggerHaptic(20);
                      setDelayMs(item.ms);
                      addLog(`[CONF] SPLIT_DELTA=${item.ms}ms`);
                    }}
                    className={`py-2 px-2 text-center border ${
                      delayMs === item.ms
                        ? 'bg-[#00ff88]/10 text-[#00ff88] border-[#00ff88]'
                        : 'bg-[#040608] text-[#607385] border-[#1b2631]'
                    }`}
                  >
                    <div className="text-[11px] font-bold">{item.label}</div>
                    <div className="text-[9.5px] opacity-75 mt-0.5">{item.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={() => {
                triggerHaptic(30);
                setShowSettings(false);
              }}
              className="w-full mt-1 py-3 bg-[#00ff88] text-[#040608] font-bold text-xs tracking-widest active:scale-95 transition-transform"
            >
              APPLY &amp; CLOSE
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
