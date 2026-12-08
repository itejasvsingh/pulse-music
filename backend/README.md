# Pulse YouTube Backend (FastAPI + yt-dlp)

Provides YouTube Music search, related radio tracks, stream extraction, and HTTP `Range`-capable audio proxying (`/api/audio/{video_id}`) for the Pulse PWA.

## Environment Variables

- `PULSE_API_SECRET` (**required**): Shared secret header (`X-Pulse-Secret`) checked on all `/api/*` endpoints (except `/api/health`). The server refuses to start if unset.
- `PORT` (optional, default `8000`): Port to bind `uvicorn`.

## Run Locally

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
export PULSE_API_SECRET="your-random-secret"
uvicorn main:app --host 0.0.0.0 --port 8000
```

## Run with Docker

```bash
cd backend
docker build -t pulse-yt-backend .
docker run -d -p 8000:8000 -e PULSE_API_SECRET="your-random-secret" --name pulse-backend pulse-yt-backend
```

## Keeping `yt-dlp` Up to Date

Upgrade `yt-dlp` via `pip install -U yt-dlp` and rebuild/redeploy when YouTube extractor fixes are needed.

Verify the running version at `GET /api/health` (`{"status": "ok", "cookieless": true, "potProviderReady": ..., "potServerVersion": ..., "proxyConfigured": ..., "fallbackInstancesReady": ..., "cachedTracks": ..., "ytDlpVersion": "..."}`).
