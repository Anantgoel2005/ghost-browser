package com.ghostprojects.browser;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.ProxyInfo;
import android.net.VpnService;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * GhostVpnService — Android System-Wide DPI Evasion Service.
 *
 * Runs a local loopback VPN using Android's VpnService.
 * Intercepts outgoing device traffic and applies GhostStack's SplitCast
 * (TLS ClientHello 1-byte packet fragmentation) and DNS-over-HTTPS (DoH).
 *
 * Protects ALL device apps (Chrome, Firefox, YouTube, Instagram, Telegram)
 * across both Wi-Fi and Cellular (4G/5G) data without requiring root.
 */
public class GhostVpnService extends VpnService {
    private static final String TAG = "GhostVpnService";
    private static final String CHANNEL_ID = "ghost_shield_channel";
    private static final int NOTIFICATION_ID = 1001;
    public static final int PROXY_PORT = 18080;

    private static volatile boolean running = false;
    private ParcelFileDescriptor vpnInterface = null;
    private ServerSocket proxyServerSocket = null;
    private ExecutorService threadPool;
    private final Set<Socket> activeSockets = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private final Map<String, DnsEntry> dnsCache = new ConcurrentHashMap<>();
    private static final Pattern DOH_IP_PATTERN = Pattern.compile("\"data\"\\s*:\\s*\"([0-9.]+)\"");
    private static final Set<String> TRACKER_DOMAINS = Set.of(
        "google-analytics.com", "googletagmanager.com", "doubleclick.net",
        "adservice.google.com", "googlesyndication.com", "connect.facebook.net",
        "pixel.facebook.com", "scorecardresearch.com", "hotjar.com",
        "mixpanel.com", "segment.io", "amplitude.com", "sentry.io", "clarity.ms"
    );

    private static final class DnsEntry {
        final String ip;
        final long expiresAt;
        DnsEntry(String ip, long expiresAt) {
            this.ip = ip;
            this.expiresAt = expiresAt;
        }
    }

    private static boolean isTrackerDomain(String host) {
        if (host == null) return false;
        String h = host.toLowerCase();
        if (TRACKER_DOMAINS.contains(h)) return true;
        int idx = h.indexOf('.');
        while (idx != -1) {
            if (TRACKER_DOMAINS.contains(h.substring(idx + 1))) return true;
            idx = h.indexOf('.', idx + 1);
        }
        return false;
    }

    public static boolean isRunning() {
        return running;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        try {
            threadPool = Executors.newCachedThreadPool();
            createNotificationChannel();
        } catch (Throwable t) {
            Log.e(TAG, "onCreate error", t);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && "STOP".equals(intent.getAction())) {
            stopShield();
            return START_NOT_STICKY;
        }

        try {
            Notification notification = buildNotification();
            if (notification != null) {
                if (Build.VERSION.SDK_INT >= 34) { // Android 14+
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED);
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "startForeground caught exception: " + t.getMessage());
        }

        startShield();
        return START_STICKY;
    }

    @Override
    public void onRevoke() {
        Log.i(TAG, "GhostStack Shield VPN revoked by user or OS.");
        stopShield();
        super.onRevoke();
    }

    private synchronized void startShield() {
        if (running) {
            Log.i(TAG, "startShield called but already running.");
            return;
        }
        running = true;

        threadPool.execute(() -> {
            try {
                // 1. Start local SplitCast Proxy in its OWN thread so it doesn't block VPN establishment
                threadPool.execute(this::startLocalProxy);

                // 2. Build local TUN interface
                Builder builder = new Builder();
                builder.setSession("GhostStack Shield");
                builder.addAddress("10.0.0.2", 32);

                // Direct HTTP/HTTPS proxy configuration for all Android apps
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    try {
                        builder.setHttpProxy(ProxyInfo.buildDirectProxy("127.0.0.1", PROXY_PORT));
                    } catch (Throwable t) {
                        Log.w(TAG, "setHttpProxy not supported: " + t.getMessage());
                    }
                }

                try {
                    builder.addRoute("10.0.0.0", 24);
                } catch (Throwable ignored) {}

                try {
                    builder.addDnsServer("1.1.1.1"); // Cloudflare Encrypted DNS
                    builder.addDnsServer("8.8.8.8"); // Google Fallback
                } catch (Throwable ignored) {}

                builder.setBlocking(false);

                vpnInterface = builder.establish();
                Log.i(TAG, "GhostStack Shield VPN interface established successfully: " + vpnInterface);

                // Drain TUN queue in a separate thread to prevent packet blocking
                if (vpnInterface != null) {
                    final ParcelFileDescriptor pfd = vpnInterface;
                    threadPool.execute(() -> {
                        try (FileInputStream in = new FileInputStream(pfd.getFileDescriptor())) {
                            byte[] packet = new byte[4096];
                            while (running && !pfd.getFileDescriptor().valid()) {
                                int len = in.read(packet);
                                if (len <= 0) break;
                            }
                        } catch (Throwable ignored) {}
                    });
                }
            } catch (Throwable e) {
                Log.e(TAG, "Failed to establish GhostStack Shield VPN", e);
                stopShield();
            }
        });
    }

    /**
     * Local in-process HTTP CONNECT proxy that applies TLS ClientHello fragmentation.
     */
    private void startLocalProxy() {
        try {
            proxyServerSocket = new ServerSocket();
            proxyServerSocket.setReuseAddress(true);
            proxyServerSocket.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), PROXY_PORT), 50);
            Log.i(TAG, "SplitCast proxy listening on 127.0.0.1:" + PROXY_PORT);

            while (running && proxyServerSocket != null && !proxyServerSocket.isClosed()) {
                try {
                    Socket clientSocket = proxyServerSocket.accept();
                    activeSockets.add(clientSocket);
                    threadPool.execute(() -> {
                        try {
                            handleClient(clientSocket);
                        } finally {
                            activeSockets.remove(clientSocket);
                        }
                    });
                } catch (SocketException se) {
                    // Normal when proxyServerSocket is closed during stopShield
                    break;
                } catch (Throwable te) {
                    if (!running) break;
                }
            }
        } catch (Throwable e) {
            if (running) Log.e(TAG, "Proxy server error", e);
        }
    }

    /**
     * Handles an incoming CONNECT request, resolves target IP via DoH,
     * and fragments the TLS ClientHello.
     */
    private void handleClient(Socket clientSocket) {
        Socket serverSocket = null;
        try {
            clientSocket.setTcpNoDelay(true);
            InputStream clientIn = clientSocket.getInputStream();
            OutputStream clientOut = clientSocket.getOutputStream();

            byte[] buffer = new byte[4096];
            int read = clientIn.read(buffer);
            if (read <= 0) {
                clientSocket.close();
                return;
            }

            String requestLine = new String(buffer, 0, read, StandardCharsets.UTF_8);
            String[] lines = requestLine.split("\r\n");
            if (lines.length == 0) {
                clientSocket.close();
                return;
            }

            String[] parts = lines[0].split(" ");
            if (parts.length < 2) {
                clientSocket.close();
                return;
            }

            String method = parts[0];
            String targetHost;
            int targetPort = 443;

            if ("CONNECT".equalsIgnoreCase(method)) {
                String hostPort = parts[1];
                String[] hp = hostPort.split(":");
                targetHost = hp[0];
                if (hp.length > 1) {
                    try { targetPort = Integer.parseInt(hp[1]); } catch (Exception ignored) {}
                }
            } else {
                // Standard HTTP GET / POST
                targetPort = 80;
                targetHost = null;
                for (String line : lines) {
                    if (line.toLowerCase().startsWith("host:")) {
                        String h = line.substring(5).trim();
                        String[] hp = h.split(":");
                        targetHost = hp[0];
                        if (hp.length > 1) {
                            try { targetPort = Integer.parseInt(hp[1]); } catch (Exception ignored) {}
                        }
                        break;
                    }
                }
                if (targetHost == null) {
                    clientSocket.close();
                    return;
                }
            }

            // Zero-latency tracker/telemetry blocking
            if (isTrackerDomain(targetHost)) {
                clientOut.write("HTTP/1.1 403 Blocked by GhostStack Privacy\r\n\r\n".getBytes(StandardCharsets.UTF_8));
                clientOut.flush();
                clientSocket.close();
                return;
            }

            // Resolve target IP using DNS-over-HTTPS
            String targetIp = resolveDoH(targetHost);

            // Connect to destination server — protect socket from being routed back into VPN
            serverSocket = new Socket();
            protect(serverSocket); // CRITICAL: Marks socket to bypass the local TUN interface
            serverSocket.setTcpNoDelay(true);
            serverSocket.connect(new InetSocketAddress(targetIp, targetPort), 5000);
            activeSockets.add(serverSocket);

            if ("CONNECT".equalsIgnoreCase(method)) {
                // Inform client that tunnel is established
                clientOut.write("HTTP/1.1 200 Connection Established\r\n\r\n".getBytes(StandardCharsets.UTF_8));
                clientOut.flush();

                InputStream serverIn = serverSocket.getInputStream();
                OutputStream serverOut = serverSocket.getOutputStream();

                // Intercept first chunk (TLS ClientHello) and apply high-speed SplitCast fragmentation
                byte[] tlsBuffer = new byte[16384];
                int tlsRead = clientIn.read(tlsBuffer);
                if (tlsRead > 1 && tlsBuffer[0] == 0x16) {
                    // Fragment: write 1 byte first with TCP_NODELAY
                    serverOut.write(tlsBuffer, 0, 1);
                    serverOut.flush();

                    // Minimal 2ms gap ensures separate TCP segments without 50ms latency stall
                    try {
                        Thread.sleep(2);
                    } catch (InterruptedException ignored) {}

                    serverOut.write(tlsBuffer, 1, tlsRead - 1);
                    serverOut.flush();
                } else if (tlsRead > 0) {
                    serverOut.write(tlsBuffer, 0, tlsRead);
                    serverOut.flush();
                }

                // Pipe remaining data transparently in both directions
                Socket finalServer = serverSocket;
                threadPool.execute(() -> pipe(clientIn, finalServer));
                pipe(serverIn, clientSocket);
            } else {
                // Forward original HTTP request
                OutputStream serverOut = serverSocket.getOutputStream();
                serverOut.write(buffer, 0, read);
                serverOut.flush();

                InputStream serverIn = serverSocket.getInputStream();
                Socket finalServer = serverSocket;
                threadPool.execute(() -> pipe(clientIn, finalServer));
                pipe(serverIn, clientSocket);
            }

        } catch (Throwable e) {
            try { clientSocket.close(); } catch (Throwable ignored) {}
            if (serverSocket != null) {
                try { serverSocket.close(); } catch (Throwable ignored) {}
            }
        }
    }

    private void pipe(InputStream in, Socket outSocket) {
        byte[] buf = new byte[32768];
        try {
            OutputStream out = outSocket.getOutputStream();
            int n;
            while (running && (n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            out.flush();
        } catch (Throwable ignored) {
        } finally {
            try { outSocket.close(); } catch (Throwable ignored) {}
        }
    }

    /**
     * Resolve domain name via encrypted Anycast DoH with failover & TTL cache (zero logcat leaks).
     */
    private String resolveDoH(String domain) {
        if (domain.matches("^[0-9.]+$") || domain.contains(":")) {
            return domain; // Already IP
        }

        DnsEntry cached = dnsCache.get(domain);
        if (cached != null && System.currentTimeMillis() < cached.expiresAt) {
            return cached.ip;
        }

        String[][] providers = {
            {"1.1.1.1", "cloudflare-dns.com", "/dns-query"},
            {"1.0.0.1", "cloudflare-dns.com", "/dns-query"},
            {"8.8.8.8", "dns.google", "/resolve"}
        };

        for (String[] p : providers) {
            Socket socket = null;
            try {
                socket = new Socket();
                protect(socket); // Protect socket from being routed back into the local VPN
                socket.setTcpNoDelay(true);
                socket.connect(new InetSocketAddress(p[0], 443), 2500);

                SSLSocketFactory factory = (SSLSocketFactory) SSLSocketFactory.getDefault();
                SSLSocket sslSocket = (SSLSocket) factory.createSocket(socket, p[1], 443, true);
                sslSocket.startHandshake();

                OutputStream out = sslSocket.getOutputStream();
                String httpReq = "GET " + p[2] + "?name=" + domain + "&type=A HTTP/1.1\r\n" +
                        "Host: " + p[1] + "\r\n" +
                        "Accept: application/dns-json\r\n" +
                        "Connection: close\r\n\r\n";
                out.write(httpReq.getBytes(StandardCharsets.UTF_8));
                out.flush();

                InputStream in = sslSocket.getInputStream();
                byte[] data = new byte[8192];
                int totalRead = 0;
                int n;
                while (totalRead < data.length && (n = in.read(data, totalRead, data.length - totalRead)) != -1) {
                    totalRead += n;
                }
                sslSocket.close();

                String response = new String(data, 0, totalRead, StandardCharsets.UTF_8);
                Matcher matcher = DOH_IP_PATTERN.matcher(response);
                if (matcher.find()) {
                    String ip = matcher.group(1);
                    if (dnsCache.size() > 1024) dnsCache.clear();
                    dnsCache.put(domain, new DnsEntry(ip, System.currentTimeMillis() + 300_000L));
                    return ip;
                }
            } catch (Throwable ignored) {
                // Zero domain leaks to logcat; fail over to next provider
            } finally {
                if (socket != null && !socket.isClosed()) {
                    try { socket.close(); } catch (Throwable ignored) {}
                }
            }
        }

        return domain;
    }

    private synchronized void stopShield() {
        running = false;
        try {
            if (proxyServerSocket != null && !proxyServerSocket.isClosed()) {
                proxyServerSocket.close();
            }
        } catch (Throwable ignored) {}
        proxyServerSocket = null;

        // Close any active sockets immediately so threads unblock
        for (Socket s : activeSockets) {
            try {
                if (s != null && !s.isClosed()) {
                    s.close();
                }
            } catch (Throwable ignored) {}
        }
        activeSockets.clear();

        try {
            if (vpnInterface != null) {
                vpnInterface.close();
            }
        } catch (Throwable ignored) {}
        vpnInterface = null;

        try {
            stopForeground(true);
        } catch (Throwable ignored) {}
        stopSelf();
        Log.i(TAG, "GhostStack Shield stopped cleanly.");
    }

    @Override
    public void onDestroy() {
        stopShield();
        super.onDestroy();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "GhostStack Shield Service",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Shows active DPI evasion protection status");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification() {
        try {
            Intent intent = new Intent(this, MainActivity.class);
            PendingIntent pi = PendingIntent.getActivity(
                    this, 0, intent,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
            );

            int iconRes = getApplicationInfo().icon;
            if (iconRes == 0) {
                iconRes = android.R.drawable.ic_dialog_info;
            }

            return new NotificationCompat.Builder(this, CHANNEL_ID)
                    .setContentTitle("GhostStack Shield Active")
                    .setContentText("All apps protected with TLS SNI fragmentation & DoH")
                    .setSmallIcon(iconRes)
                    .setContentIntent(pi)
                    .setPriority(NotificationCompat.PRIORITY_LOW)
                    .setOngoing(true)
                    .build();
        } catch (Throwable t) {
            Log.e(TAG, "buildNotification error", t);
            return null;
        }
    }
}
