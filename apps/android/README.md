# Ghost Browser for Android

This is the new native Android implementation of Ghost Browser. It is intentionally separate from the
legacy Capacitor prototype in `/Android`.

## Requirements

- Android Studio with JDK 17 or newer
- Android SDK 35
- An Android 8.0 (API 26) or newer device or emulator

## Build

From this directory:

```powershell
./gradlew.bat testDebugUnitTest assembleDebug
```

The debug APK is produced at `app/build/outputs/apk/debug/app-debug.apk`.

See [`../../docs/ANDROID_TESTING.md`](../../docs/ANDROID_TESTING.md) for the device test checklist and
current limitations.

## Current foundation

- Native Kotlin and Jetpack Compose interface
- Adaptive phone/tablet tab navigation
- URL and search resolution
- Secure-by-default WebView configuration
- Multi-tab state and user-initiated popup handling
- Back, forward, reload, home, download, and external URL support
- Persistent sessions that recover tabs after an app restart
- Bookmarks, history, sharing, file uploads, and external-app links
- Runtime camera and microphone permission bridging for secure pages
- Opt-in Ghost Route with encrypted DNS, hostname-level tracker blocking, and experimental TLS
  compatibility fragmentation
- Unit-tested address handling and session serialization

Private browsing, location and notification permissions, Dark Room, and the complete settings
experience are the next milestones. Ghost Route is an initial Android-native connectivity layer, not
yet feature-equivalent to every desktop GhostStack transport.
