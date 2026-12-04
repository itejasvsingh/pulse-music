FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg && \
    rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY main.py .

EXPOSE 8000

# Auto-update yt-dlp on container startup; pair with a daily restart schedule
CMD ["sh", "-c", "pip install --no-cache-dir -q -U yt-dlp && exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
