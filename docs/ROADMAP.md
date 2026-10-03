# Ghost Browser Development Roadmap

This roadmap covers the desktop browser, native Android application, and Dark Room. iOS work is
intentionally out of scope until the Android product is stable.

## Release principles

- Reliability and understandable privacy behavior come before feature count.
- Desktop and Android share protocols and visual language, not platform-specific UI code.
- A feature is complete only when it includes error states, accessibility, tests, and documentation.
- Private keys and durable credentials must use operating-system protected storage.
- Every release must be reproducible by a contributor through documented commands and CI.

## Milestone 1 — Foundations

- [x] Restore the shared v1.1.0 repository in a permanent workspace.
- [x] Create an isolated native Android project.
- [x] Add native navigation, URL/search handling, tabs, downloads, and adaptive layouts.
- [x] Add Android unit tests and a repeatable debug build.
- [x] Add desktop and Android continuous integration.
- [ ] Add architecture decision records for browser state, storage, and Dark Room encryption.
- [ ] Measure desktop startup, tab-switch latency, memory, and crash behavior as a baseline.

## Milestone 2 — Desktop reliability

- [ ] Finish popup and new-window policies for user gestures, redirects, and OAuth flows.
- [ ] Persist and restore windows, tabs, groups, pinned tabs, and recently closed tabs.
- [ ] Complete downloads, file selection, printing, fullscreen, zoom, and find-in-page.
- [ ] Add durable bookmarks, history, and per-site permissions.
- [ ] Validate keyboard navigation, screen readers, scaling, reduced motion, and high contrast.
- [ ] Add automated navigation and session-restoration tests.

## Milestone 3 — Android browser MVP

- [x] Persist tabs and safely restore them after process death.
- [ ] Preserve independent WebView state for each live tab within a memory budget.
- [ ] Add recently closed tabs and a complete download manager.
- [x] Add durable bookmarks and history.
- [ ] Finish runtime permission prompts and media playback handling.
- [x] Add file uploads and external-app handling.
- [ ] Add private tabs with isolated cookies, cache, and history.
- [ ] Add site information, certificate details, cookie controls, and per-site permissions.
- [ ] Add settings, search engine selection, desktop-site mode, and accessibility controls.
- [x] Add an opt-in loopback HTTPS route with encrypted DNS, conservative tracker blocking, and
  experimental TLS ClientHello fragmentation.
- [ ] Add per-site Ghost Route exceptions, broader compatibility testing, and transport diagnostics.
- [ ] Add phone, tablet, foldable, landscape, split-screen, keyboard, and pointer tests.
- [ ] Replace placeholder branding with production launcher icons and onboarding.

## Milestone 4 — Dark Room reliability

- [ ] Define and version the encrypted message protocol.
- [ ] Persist room membership independently from the 30-day message lifetime.
- [ ] Add message IDs, acknowledgements, ordering, retries, and duplicate suppression.
- [ ] Add heartbeat detection, reconnect backoff, offline queues, and missed-message replay.
- [ ] Move identity keys to Windows Credential Manager and Android Keystore.
- [ ] Store encrypted attachments with the same expiry policy as messages.
- [ ] Add room lists, unread state, drafts, search, and explicit connection status.
- [ ] Add network-loss, server-restart, clock-skew, and concurrent-device tests.
- [ ] Complete an external cryptography and protocol review before a production claim.

## Milestone 5 — Privacy and release readiness

- [ ] Publish a clear threat model and accurately document what each privacy control protects.
- [ ] Audit dependencies and remove or upgrade vulnerable packages.
- [ ] Test DNS, WebRTC, cookie, storage, fingerprint, and private-session behavior.
- [ ] Add crash reporting that is off by default and strips browsing data.
- [ ] Produce signed Windows installers, portable builds, and Android App Bundles in CI.
- [ ] Run accessibility, performance, security, and release-candidate test passes.

## Android MVP exit criteria

The Android MVP is ready for team testing when it can complete a 30-minute browsing session with at
least ten tabs, survive process recreation, upload and download files, handle permissions correctly,
retain bookmarks and history, isolate private tabs, and reconnect to Dark Room without losing or
duplicating acknowledged messages.
