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
   - `YTDLP_BACKEND_URL` (optional; Render FastAPI `yt-dlp` + `bgutil` PO token backend URL)
   - `PULSE_API_SECRET` (required if `YTDLP_BACKEND_URL` is set; must match backend `PULSE_API_SECRET`)
   - `RAPIDAPI_KEY` (optional; enables third-party RapidAPI YouTube audio downloader for offline downloads and streaming fallback, relayed via Render `/api/relay`)
   - `RAPIDAPI_YT_HOST` (optional; e.g. `youtube-mp36.p.rapidapi.com` or `youtube-mp310.p.rapidapi.com`)
   - `RAPIDAPI_YT_ENDPOINT` (optional; full endpoint URL or path, e.g. `https://youtube-mp310.p.rapidapi.com/download/mp3` or `/dl`)
   - `RAPIDAPI_YT_METHOD` (optional; `GET` default, or `POST`)
   - `RAPIDAPI_YT_PARAM` (optional; query/body param name, `url` default, or `id` if the provider expects raw 11-char video ID)
   - `RAPIDAPI_YT_EXTRA` (optional; extra query string like `format=mp3` or JSON string merged into query/body)
   - `RAPIDAPI_YT_KEY` (optional; per-provider RapidAPI key override, defaults to `RAPIDAPI_KEY`)
   - `RAPIDAPI3_HOST` (optional; e.g. `youtube-music-api3.p.rapidapi.com`, used only as a YouTube search fallback when Piped fails or returns empty)
   - `RAPIDAPI3_KEY` (optional; RapidAPI key for `RAPIDAPI3_HOST`, used only as a YouTube search fallback)
   - `SPOTIFY_CLIENT_ID` (optional; enables importing public Spotify playlists by link)
   - `SPOTIFY_CLIENT_SECRET` (optional; required if `SPOTIFY_CLIENT_ID` is set)
   - `FIREBASE_ADMIN_PROJECT_ID` (optional, on backend; enables Phone Number + PIN login via Firebase Admin custom tokens)
   - `FIREBASE_ADMIN_CLIENT_EMAIL` (optional, on backend; Firebase Admin service-account email)
   - `FIREBASE_ADMIN_PRIVATE_KEY` (optional, on backend; Firebase Admin service-account private key)
   - Backup providers `RAPIDAPI_YT_2_*` through `RAPIDAPI_YT_5_*` (automatic failover on HTTP `429` or provider errors):
     - Example backup provider: `RAPIDAPI_YT_2_HOST=youtube-mp3-audio-video-downloader.p.rapidapi.com`, `RAPIDAPI_YT_2_ENDPOINT=/download-mp3`, `RAPIDAPI_YT_2_PARAM=url`, `RAPIDAPI_YT_2_EXTRA=format=mp3` (also supports two-step `progress_url` polling)

> **Security Note (Phone + PIN login):** Phone + PIN login trades some strength for SMS-free onboarding (a 4–6 digit PIN has a smaller keyspace than a full password, even with bcrypt hashing and a 5-attempt / 15-minute lockout). Treat Phone + PIN sessions as lower-trust than Email + Password for sensitive account actions.

## Optional YouTube Backend Hosting

See [`backend/README.md`](backend/README.md) and [`backend/Dockerfile`](backend/Dockerfile) to self-host or deploy the FastAPI `yt-dlp` audio proxy (Render, Railway, Fly.io, or a VPS with a daily restart cron to auto-update `yt-dlp`).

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

