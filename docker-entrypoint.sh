#!/bin/sh
set -e

mkdir -p \
  /app/db \
  /app/storage/uploads \
  /app/storage/frames \
  /app/storage/clips \
  /app/storage/thumbnails \
  /app/storage/tmp

# Sync SQLite schema cleanly without dropping existing user data
if [ -f /app/prisma/schema.prisma ]; then
  echo "[entrypoint] Ensuring SQLite database schema..."
  prisma db push --skip-generate --schema=/app/prisma/schema.prisma
fi

echo "[entrypoint] Starting Studio server on ${HOSTNAME:-0.0.0.0}:${PORT:-3000}"
exec node /app/server.js
