#!/bin/bash
# Builds the version set in gradle.properties and uploads it to GitHub Releases.
# Installed apps are offered it once the updated latest.json is live on the website.
# Usage: ./release.sh "What's new, in one or two sentences"
set -euo pipefail
cd "$(dirname "$0")"

NOTES=${1:?Say what is new, for example: ./release.sh \"Fixes playback over Bluetooth\"}
REPO=itejasvsingh/pulse-music
# Installed apps only accept updates signed with this key
KEY=d62a320531236e2a7502ab548631e274f2a8bc2ca81046b27449a157ce4a5c13
LATEST=../frontend/public/android/latest.json

CODE=$(sed -n 's/^pulseVersionCode=//p' gradle.properties)
NAME=$(sed -n 's/^pulseVersionName=//p' gradle.properties)
TAG="android-v$NAME"
APK="dist/pulse-$NAME.apk"
SDK=$(sed -n 's/^sdk.dir=//p' local.properties)

if [ -f "$LATEST" ] && [ "$CODE" -le "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["versionCode"])' "$LATEST")" ]; then
  echo "Raise pulseVersionCode and pulseVersionName in gradle.properties first." >&2
  exit 1
fi

./gradlew assembleRelease --console=plain -q
mkdir -p dist "$(dirname "$LATEST")"
cp app/build/outputs/apk/release/app-release.apk "$APK"
"$SDK/build-tools/36.0.0/apksigner" verify --print-certs "$APK" | grep -q "$KEY" ||
  { echo "This APK is not signed with the Pulse release key." >&2; exit 1; }

gh release create "$TAG" "$APK" --repo "$REPO" --target main --title "Pulse for Android $NAME" --notes "$NOTES"

CODE=$CODE NAME=$NAME NOTES=$NOTES APK=$APK URL="https://github.com/$REPO/releases/download/$TAG/pulse-$NAME.apk" \
python3 - "$LATEST" <<'PY'
import hashlib, json, os, sys
apk = open(os.environ["APK"], "rb").read()
with open(sys.argv[1], "w") as f:
    json.dump({
        "versionCode": int(os.environ["CODE"]),
        "versionName": os.environ["NAME"],
        "url": os.environ["URL"],
        "sha256": hashlib.sha256(apk).hexdigest(),
        "size": len(apk),
        "notes": os.environ["NOTES"],
    }, f, indent=2)
    f.write("\n")
PY
echo "Uploaded $TAG. Commit frontend/public/android/latest.json and push to main to offer it to installed apps."
