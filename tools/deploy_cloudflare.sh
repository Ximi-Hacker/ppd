#!/usr/bin/env bash
# Build and upload GHOSTNET to an existing Cloudflare Pages project.
#   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... tools/deploy_cloudflare.sh <project-name>
# The project must be protected by Cloudflare Access (login by e-mail code), with a bypass only
# for /v (read-only viewer) and /api/blob (encrypted blobs), and a KV binding named SHARES.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
: "${1:?project name}"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
node "$root/ppdgraph/cloud/build_site.js" "$tmp/site"
cd "$root/ppdgraph/cloud"   # wrangler picks up ./functions from here
npx --yes wrangler@4 pages deploy "$tmp/site" --project-name "$1" --branch main --commit-dirty=true
rm -rf "$root/ppdgraph/cloud/.wrangler"
