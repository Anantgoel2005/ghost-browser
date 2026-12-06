// GhostStack Shield — Client Dissector & Checksum Utilities (Zero Telemetry)
(function () {
  // 1. OS Auto-Detection for Primary CTA
  const heroBtn = document.getElementById('heroDownloadBtn');
  const heroBtnLabel = document.getElementById('heroDownloadLabel');

  if (heroBtn && heroBtnLabel) {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) {
      heroBtn.href = './release/GhostStack-Shield-Android.apk';
      heroBtnLabel.textContent = 'GET ANDROID_APK (5.0 MB)';
    } else if (/iPhone|iPad|iPod/i.test(ua)) {
      heroBtn.href = './release/GhostStack-Shield-iOS.mobileconfig';
      heroBtnLabel.textContent = 'GET IOS_MOBILECONFIG';
    } else if (/Linux/i.test(ua)) {
      heroBtn.href = './release/GhostStack-Shield-v1.1-linux-x64.tar.gz';
      heroBtnLabel.textContent = 'GET LINUX_X64.TAR.GZ';
    } else {
      heroBtn.href = './release/GhostStack-Shield-Setup-v1.1.exe';
      heroBtnLabel.textContent = 'GET WIN64_SETUP.EXE';
    }
  }

  // 2. Interactive TCP / SOCKS5h Frame Dissector
  const dissectorPanel = document.getElementById('dissectorPanel');
  const tabTurbo = document.getElementById('tabTurbo');
  const tabTor = document.getElementById('tabTor');
  const stageBadge = document.getElementById('stageBadge');
  const hexDump = document.getElementById('hexDump');
  const wireLine = document.getElementById('wireLine');
  const chip1 = document.getElementById('chip1');
  const chip2 = document.getElementById('chip2');
  const destTitle = document.getElementById('destTitle');
  const destSub = document.getElementById('destSub');
  const mSpeed = document.getElementById('mSpeed');
  const mDns = document.getElementById('mDns');
  const mDnsSub = document.getElementById('mDnsSub');
  const mPrivacy = document.getElementById('mPrivacy');
  const mPrivacySub = document.getElementById('mPrivacySub');

  function setPreviewMode(mode) {
    if (!tabTurbo || !tabTor) return;
    if (mode === 'tor') {
      dissectorPanel?.classList.add('tor-active');
      tabTurbo.className = 'mode-tab';
      tabTor.className = 'mode-tab active-tor';
      stageBadge.textContent = 'SOCKS5H_FAIL_CLOSED';
      stageBadge.style.color = '#ffb000';
      if (hexDump) {
        hexDump.innerHTML =
          '<span class="hx-tor">05 01 00 03 [LEN]</span>' +
          '<span class="hx-gap">--&gt;</span>' +
          '<span class="hx-seg2">ATYP=DOMAINNAME (EXIT_DNS) // KILL_SWITCH=503</span>';
      }
      wireLine.className = 'wire-line tor-line';
      chip1.className = 'packet-chip tor-chip';
      chip1.textContent = 'VER:05';
      chip2.className = 'packet-chip p2 tor-chip';
      chip2.textContent = 'ATYP:03';
      destTitle.textContent = 'TOR_GUARD';
      destSub.textContent = 'IP + DNS MASKED';
      mSpeed.textContent = '3-HOP ONION';
      mSpeed.style.color = '#ffb000';
      mDns.textContent = 'EXIT_NODE';
      if (mDnsSub) mDnsSub.textContent = 'REMOTE_DNS';
      mPrivacy.textContent = 'KILL_503';
      if (mPrivacySub) mPrivacySub.textContent = 'FAIL_CLOSED';
    } else {
      dissectorPanel?.classList.remove('tor-active');
      tabTurbo.className = 'mode-tab active-turbo';
      tabTor.className = 'mode-tab';
      stageBadge.textContent = 'TCP_NODELAY + 2ms';
      stageBadge.style.color = '#00ff88';
      if (hexDump) {
        hexDump.innerHTML =
          '<span class="hx-seg1">16</span>' +
          '<span class="hx-gap">[+2ms GAP]</span>' +
          '<span class="hx-seg2">03 01 02 00 01 00 ... EXT[0x0000 SNI]</span>';
      }
      wireLine.className = 'wire-line';
      chip1.className = 'packet-chip';
      chip1.textContent = '0x16 [1B]';
      chip2.className = 'packet-chip p2';
      chip2.textContent = '+2ms REST';
      destTitle.textContent = 'ORIGIN_443';
      destSub.textContent = 'DPI BYPASSED';
      mSpeed.textContent = '2ms SPLIT';
      mSpeed.style.color = '#00ff88';
      mDns.textContent = 'H2_WIRE';
      if (mDnsSub) mDnsSub.textContent = 'MULLVAD_DNS';
      mPrivacy.textContent = '0x00_LOG';
      if (mPrivacySub) mPrivacySub.textContent = 'DISK_TRACE';
    }
    if (hexDump) {
      hexDump.classList.remove('flash');
      void hexDump.offsetWidth;
      hexDump.classList.add('flash');
    }
  }

  tabTurbo?.addEventListener('click', () => setPreviewMode('turbo'));
  tabTor?.addEventListener('click', () => setPreviewMode('tor'));

  // 2b. Subtle Scroll-Reveal Observer
  const revealTargets = document.querySelectorAll('.spec-cell, .trace-box, .dl-card, .faq-item');
  if ('IntersectionObserver' in window && revealTargets.length) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -24px 0px' });
    revealTargets.forEach((el, idx) => {
      el.classList.add('reveal');
      el.style.transitionDelay = `${(idx % 4) * 55}ms`;
      observer.observe(el);
    });
  }

  // 3. Copy SHA-256 Checksum Buttons
  document.querySelectorAll('.copy-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const hash = btn.getAttribute('data-copy');
      if (!hash) return;
      try {
        await navigator.clipboard.writeText(hash);
        const orig = btn.textContent;
        btn.textContent = 'COPIED';
        setTimeout(() => { btn.textContent = orig; }, 1400);
      } catch {}
    });
  });

  // 4. FAQ Accordion ([+] / [-])
  document.querySelectorAll('.faq-q').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = btn.closest('.faq-item');
      if (!item) return;
      item.classList.toggle('open');
      const chev = item.querySelector('.faq-chevron');
      if (chev) chev.textContent = item.classList.contains('open') ? '[-]' : '[+]';
    });
  });
})();
