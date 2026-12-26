#!/usr/bin/env bash
# Build one release sequentially without exhausting a shared small server.
set -euo pipefail
release=$(pwd -P)
test -f "$release/compose.yaml"
test -f /opt/kugni/KUGNI-MANAGED
case "$release" in /opt/kugni/releases/*) ;; *) echo 'Not a managed release directory'; exit 1;; esac
tag=$(basename "$release")
if test "${1:-}" != '--web-only'; then
  docker build -t "kugni-api:$tag" -f api/Dockerfile .
fi
docker run --rm --name kugni-web-build --memory=768m --memory-swap=1536m --cpus=1 \
  -e NODE_OPTIONS=--max-old-space-size=512 -e NEXT_TELEMETRY_DISABLED=1 \
  -e API_INTERNAL_URL=http://api:8000 -e SITE_URL=https://www.kugni.com \
  -e KUGNI_BUILD_CPUS=1 -v "$release:/srv" -w /srv/web node:22-bookworm-slim \
  sh -c 'npm ci --no-audit --no-fund && npm run build'
# The regular source .dockerignore intentionally excludes .next. Supply a
# separate context containing only the three required runtime directories.
context=$(mktemp -d "$release/.runtime-context.XXXXXXXX")
trap 'rm -rf -- "$context"' EXIT
mkdir -p "$context/web/.next"
cp -a web/.next/standalone "$context/web/.next/"
cp -a web/.next/static "$context/web/.next/"
cp -a web/public "$context/web/"
cp web/Dockerfile.prebuilt "$context/Dockerfile"
docker build -t "kugni-web:$tag" "$context"
echo 'KUGNI release images built.'
