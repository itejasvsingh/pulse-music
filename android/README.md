# Pulse for Android

Shows the Pulse website and plays the music with Android's own player (Media3), so it keeps going
while the phone is locked, the app is closed or the web page is gone.

- `PlaybackService`: the player and queue, and everything that decides what plays next.
- `StreamLinks`: gets a song's link when it is needed, and a new one if it stops working.
- `OfflineSongs`: copies of the songs downloaded in Pulse.
- `Updater`: offers new versions of the app.
- `MainActivity`: the web page and the messages between it and the player.

The website's side is in `frontend/src/lib/native-player.ts` and `frontend/src/hooks/useNativePlayer.ts`.

## Updates

The screens come from the live website, so website releases reach the app without a new APK. Older
apps keep loading the newest website, so keep the messages between the two compatible.

Changes in this folder need a new APK, which `Updater` offers when the app is opened:

1. Raise `pulseVersionCode` and `pulseVersionName` in `gradle.properties`, commit and push to `main`.
2. Run `./release.sh "What's new"`. It builds, checks the signing key and uploads to GitHub Releases.
3. Commit `frontend/public/android/latest.json` and push to `main`. Apps see it once the site deploys.

## Build

Needs JDK 17 or newer and the Android SDK (set `sdk.dir` in `local.properties`).

```bash
./gradlew assembleRelease
```

Signing uses `pulse-release.keystore` and `keystore.properties`, which are not in git. Back them up:
Android only installs an update signed with the same key.

To test against a local website, run `adb reverse tcp:3766 tcp:3766` and build with
`./gradlew assembleDebug -PpulseBaseUrl=http://localhost:3766`.
