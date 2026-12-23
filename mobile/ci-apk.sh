#!/usr/bin/env bash
# Builds the phone app on GitHub (.github/workflows/build.yml). Needs two repo secrets, each a base64 copy of a file on the PC:
# ANDROID_KEYSTORE (~/.android/debug.keystore) and GOOGLE_SERVICES (mobile/android/app/google-services.json).
# Without them the app is only compiled, as a check. With them it must carry the same signature as the 1.1.0 release, or
# Android would refuse it as an update, so anything else fails here.
set -euo pipefail
cd "$(dirname "$0")"
export ANDROID_USER_HOME="$HOME/.android"
mkdir -p "$ANDROID_USER_HOME" out
signed=no
if [[ -n ${ANDROID_KEYSTORE:-} && -n ${GOOGLE_SERVICES:-} ]]; then
  signed=yes
  tr -d '\r\n ' <<<"$ANDROID_KEYSTORE" | base64 -d > "$ANDROID_USER_HOME/debug.keystore"
  tr -d '\r\n ' <<<"$GOOGLE_SERVICES" | base64 -d > android/app/google-services.json
fi
flutter build apk --release
apk=build/app/outputs/flutter-apk/app-release.apk
version=$(sed -n 's/^version: *\([0-9.]*\).*/\1/p' pubspec.yaml)
if [[ $signed = no ]]; then
  echo "::notice::Homelab $version compiles. No app file is kept: ANDROID_KEYSTORE and GOOGLE_SERVICES are not both set."
  exit 0
fi
signer=$(ls "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -1)
cert() { "$signer" verify --print-certs "$1" | sed -n 's/^.*certificate SHA-256 digest: *//p' | head -1; }
gh release download v1.1.0 -R "$GITHUB_REPOSITORY" -p '*.apk' -O "$RUNNER_TEMP/installed.apk"
new=$(cert "$apk") old=$(cert "$RUNNER_TEMP/installed.apk")
if [[ -z $new || $new != "$old" ]]; then
  echo "::error::This key is not the one 1.1.0 was signed with, so phones would refuse the update."
  exit 1
fi
cp "$apk" "out/Homelab-$version.apk"
echo "::notice::Homelab $version is signed like 1.1.0."
