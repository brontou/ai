# ── Stage 1: Install dependencies ───────────────────────────────────────────
FROM node:22-bookworm-slim AS deps
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    openssl \
  && rm -rf /var/lib/apt/lists/*

COPY package.json ./
COPY prisma ./prisma
RUN npm install --no-audit --no-fund --legacy-peer-deps

# ── Stage 2: Build standalone Next.js production bundle ─────────────────────
FROM node:22-bookworm-slim AS builder
WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
ENV DATABASE_URL="file:/tmp/build-placeholder.db"

COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN npm run build

# ── Stage 3: Production runtime with FFmpeg, Python3, curl, and yt-dlp ──────
FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV DATABASE_URL="file:/app/db/custom.db"
ENV STORAGE_ROOT="/app/storage"
ENV PYTHON_BIN="python3"

# Runtime system binaries (prevents spawn ENOENT errors in production)
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    ffmpeg \
    openssl \
    python3 \
    tini \
  && rm -rf /var/lib/apt/lists/*

# Install standalone yt-dlp binary matching container architecture
RUN ARCH="$(dpkg --print-architecture)" \
  && if [ "$ARCH" = "arm64" ]; then YTDLP_ASSET="yt-dlp_linux_aarch64"; else YTDLP_ASSET="yt-dlp_linux"; fi \
  && curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/${YTDLP_ASSET}" -o /usr/local/bin/yt-dlp \
  && chmod +x /usr/local/bin/yt-dlp

# Install Prisma CLI globally so entrypoint can initialize/sync SQLite schema on boot
RUN npm install -g --no-audit --no-fund prisma@6.11.1

# Copy Next.js standalone server + static assets
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/data ./data
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/bin ./bin
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# Prepare persistent mount points and ensure non-root node user owns writable dirs
RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
  && if [ -f /app/bin/yt-dlp ]; then chmod +x /app/bin/yt-dlp; fi \
  && mkdir -p /app/db /app/storage/uploads /app/storage/frames /app/storage/clips /app/storage/thumbnails /app/storage/tmp \
  && chown -R node:node /app/db /app/storage /app/data /app/bin /app/prisma

USER node

VOLUME ["/app/db", "/app/storage"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT:-3000}/" >/dev/null || exit 1

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
