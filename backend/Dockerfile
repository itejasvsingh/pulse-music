FROM python:3.12-slim

WORKDIR /app

# Install ffmpeg, git, curl, and unzip for yt-dlp remuxing and Deno/bgutil setup
RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg git curl ca-certificates unzip && \
    rm -rf /var/lib/apt/lists/*

# Install Deno system-wide
ENV DENO_INSTALL=/usr/local
RUN curl -fsSL https://deno.land/install.sh | sh -s -- -y

# Clone and install bgutil PO token HTTP server (tag 2.0.2)
RUN git clone --single-branch --branch 2.0.2 --depth 1 \
    https://github.com/Brainicism/bgutil-ytdlp-pot-provider.git /opt/bgutil && \
    cd /opt/bgutil/server && \
    deno install --node-modules-dir=auto --allow-scripts=npm:canvas

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && \
    pip install --no-cache-dir -U "yt-dlp[default]"

COPY main.py .
COPY phone_auth.py .
COPY start.sh .
RUN chmod +x /app/start.sh

EXPOSE 8000

CMD ["/app/start.sh"]
