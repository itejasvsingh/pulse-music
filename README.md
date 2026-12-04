# Pulse

Ad-free hybrid music PWA (Next.js 16 App Router + Dexie IndexedDB + Firebase Auth & Firestore + optional FastAPI `yt-dlp` backend).

## Local Development

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

## Firebase Setup (Cloud Sync)

1. Create a Firebase project in the [Firebase Console](https://console.firebase.google.com/).
2. Enable **Authentication → Sign-in method → Email/Password**.
3. Enable **Cloud Firestore** (Standard edition).
4. Add your Vercel domain (e.g. `pulse-music-steel.vercel.app`) under **Authentication → Settings → Authorized domains**.
5. Deploy Firestore Security Rules from the repo root:
   ```bash
   npx firebase-tools login
   npx firebase-tools use <YOUR_FIREBASE_PROJECT_ID>
   npx firebase-tools deploy --only firestore:rules
   ```
6. Copy your Firebase web config into `frontend/.env.local` (and into Vercel Project Environment Variables):
   - `NEXT_PUBLIC_FIREBASE_API_KEY`
   - `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
   - `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
   - `NEXT_PUBLIC_FIREBASE_APP_ID`
   - `YTDLP_BACKEND_URL` (URL of the FastAPI `yt-dlp` backend; required for YouTube offline downloads)
   - `PULSE_API_SECRET` (required if `YTDLP_BACKEND_URL` is set; must match backend `PULSE_API_SECRET`)

## Optional YouTube Backend Hosting

See [`backend/README.md`](backend/README.md) and [`backend/Dockerfile`](backend/Dockerfile) to self-host or deploy the FastAPI `yt-dlp` audio proxy (Render, Railway, Fly.io, or a VPS with a daily restart cron to auto-update `yt-dlp`). Configure `YTDLP_BACKEND_URL` and the matching `PULSE_API_SECRET` in the frontend deployment to enable YouTube offline downloads.

## Deploy to Vercel

Push to `main` (linked to Vercel with Root Directory `frontend/`) or run:
```bash
cd frontend
npx vercel --prod
```

## iPhone Manual Test Checklist

- [ ] **Lock Screen Controls:** Start a track, lock your iPhone, and verify artwork, title, artist, Play/Pause, Next/Previous, and scrubbing on the Lock Screen.
- [ ] **AirPods / Headphone Buttons:** Single-press Play/Pause, double-press Next Track, triple-press Previous Track.
- [ ] **Audio Interruption (Call / Siri):** Play a track, trigger Siri or a phone call, then dismiss/hang up and verify playback resumes automatically only if it was playing before (and stays paused if you paused manually before the call).
- [ ] **Airplane Mode Offline Playback:** Download a track in Downloads, enable Airplane Mode, force-quit and reopen the Home Screen PWA, and verify instant playback from IndexedDB with zero network requests.

