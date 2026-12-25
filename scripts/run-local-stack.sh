#!/usr/bin/env bash
# TutorSpace local stack: Vite + bot API (use tunnels for real Telegram Mini App)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if [[ ! -f "$ROOT/bot.env" ]]; then
  echo "Missing $ROOT/bot.env — copy from bot.env.example and set BOT_TOKEN"
  exit 1
fi

export $(grep -v '^#' "$ROOT/bot.env" | xargs -d '\n' 2>/dev/null || true)

echo "=== Bot API health (after start): curl http://127.0.0.1:${API_PORT:-8080}/health ==="
echo "=== Mini App dev: http://localhost:5173 ==="
echo "=== Telegram: open https://t.me/${BOT_USERNAME#@} and send /start ==="
echo ""
echo "For Mini App inside Telegram use HTTPS tunnels (localtunnel often 403 in Telegram):"
echo "  cloudflared tunnel --url http://127.0.0.1:5173"
echo "  cloudflared tunnel --url http://127.0.0.1:8080"
echo "Set WEBAPP_URL, WEBAPP_ORIGIN, VITE_BACKEND_URL to the trycloudflare.com URLs, restart Vite+bot,"
echo "then: curl setChatMenuButton with WEBAPP_URL (see docs). Vite needs server.allowedHosts: true."