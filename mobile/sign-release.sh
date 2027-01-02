#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
: "${WORSYNC_KEYS:?Set WORSYNC_KEYS to the absolute private signing directory}"
: "${1:?Supply absolute path to extracted Android artifact}"
ks="$WORSYNC_KEYS/worsync.p12"
pass="$WORSYNC_KEYS/password.txt"
expected=$(cat android-cert.sha256)
actual=$(keytool -exportcert -alias worsync -keystore "$ks" -storepass:file "$pass" | openssl dgst -sha256 -r | cut -d' ' -f1)
[[ "$actual" == "$expected" ]] || { echo "Wrong Android signing certificate" >&2; exit 1; }
out="$1/WorSync-Mobile-$(node -p "require('./package.json').version")"
apksigner sign --ks "$ks" --ks-key-alias worsync --ks-pass "file:$pass" --out "$out.apk" "$1/app-release-unsigned.apk"
apksigner verify --verbose --print-certs "$out.apk" | grep -F "certificate SHA-256 digest: $expected"
jarsigner -keystore "$ks" -storepass:file "$pass" -signedjar "$out.aab" "$1/app-release.aab" worsync
jarsigner -verify "$out.aab"
