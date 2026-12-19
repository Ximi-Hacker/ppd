#!/usr/bin/env bash
# Upload the app (ppdgraph/web) to an existing Cloudflare Pages project.
#   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... tools/deploy_cloudflare.sh <project-name>
# The project must already be protected by a Cloudflare Access application (login by e-mail code).
set -euo pipefail
cd "$(dirname "$0")/.."
: "${1:?project name}"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
cp -r ppdgraph/web "$tmp/site"
find "$tmp/site" -name "__pycache__" -prune -exec rm -rf {} +
npx --yes wrangler@4 pages deploy "$tmp/site" --project-name "$1" --branch main --commit-dirty=true
