#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="$ROOT_DIR/release"
BUILD_TMP="$(mktemp -d)"
trap 'rm -rf "$BUILD_TMP"' EXIT

echo "[iOS Test Build] Building Capacitor web bundle & syncing iOS..."
cd "$ROOT_DIR/Android"
npm ci
npm run build
npx cap sync ios

mkdir -p "$OUT_DIR"
cd "$ROOT_DIR/Android/ios/App"

echo "[iOS Test Build] Archiving unsigned device build (GhostStack-Shield-iOS-Test.ipa)..."
xcodebuild clean archive \
  -project App.xcodeproj \
  -scheme App \
  -destination "generic/platform=iOS" \
  -configuration Release \
  -archivePath "$BUILD_TMP/GhostStackShield.xcarchive" \
  CODE_SIGN_IDENTITY="" \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGNING_ALLOWED=NO

mkdir -p "$BUILD_TMP/Payload"
cp -R "$BUILD_TMP/GhostStackShield.xcarchive/Products/Applications/App.app" "$BUILD_TMP/Payload/"
(cd "$BUILD_TMP" && zip -qr "$OUT_DIR/GhostStack-Shield-iOS-Test.ipa" Payload)

echo "[iOS Test Build] Done: $OUT_DIR/GhostStack-Shield-iOS-Test.ipa"
