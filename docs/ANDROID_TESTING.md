# Native Android v0.2 Test Guide

The native Android browser is in `apps/android`. It is independent of the legacy Capacitor prototype.

## Install the debug build

1. Enable developer options and USB debugging on an Android 8.0 or newer device.
2. Connect the device and approve the debugging prompt.
3. From `apps/android`, run:

```powershell
./gradlew.bat testDebugUnitTest assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The APK can also be transferred to a device and installed manually.

## Testable v0.2 features

- Enter a URL or search phrase in the address bar.
- Navigate back, forward, home, and reload from the bottom toolbar.
- Open the tab screen, create multiple tabs, switch tabs, and close them.
- Force-stop and reopen the app; tabs and the selected tab should return.
- Bookmark a page from the menu and reopen it from the Bookmarks panel.
- Open History and confirm completed page visits appear in newest-first order.
- Clear browsing history from the History panel.
- Share the current page through Android's system share sheet.
- Upload a file from a page containing an HTML file input.
- Download a file and confirm Android posts a completed-download notification.
- Open a telephone, mail, map, or app link and confirm Android hands it to the appropriate app.
- On an HTTPS WebRTC page, request camera or microphone access and verify the Android permission prompt.

## Ghost Route checks

1. Open the browser menu and select **Ghost Route**.
2. Enable Ghost Route. The status card should change to **Protected route active**.
3. Return to the browser and load two HTTPS websites. Reopen Ghost Route and verify that
   **Secure tunnels** and **Encrypted DNS resolutions** increased.
4. Enable **Block known trackers**, visit a page that uses a listed analytics provider, and verify
   that **Tracker connections blocked** increases without breaking the main page.
5. Leave **TLS compatibility fragmentation** off for ordinary browsing. Enable it only to test a
   network where an HTTPS site fails normally, then reload the page.
6. Disable Ghost Route and verify that ordinary browsing still works immediately.

Ghost Route is a compatibility and privacy feature. It does not ignore certificate errors, decrypt
HTTPS content, conceal device-wide traffic, or replace a VPN.
- Rotate the device and test split-screen. The active URL and browser controls should remain usable.

## Expected limitations in v0.2

- Switching tabs reloads the selected page instead of preserving a live WebView for every tab.
- Private browsing and cookie-isolated profiles are not implemented yet.
- Location and notification permission prompts are not implemented yet.
- Download history and cancellation controls are not implemented yet.
- Dark Room is not connected to the native application yet.

Report a defect with the Android version, device model, exact URL, reproduction steps, screenshot, and
whether the issue also occurs in Chrome on the same device.
