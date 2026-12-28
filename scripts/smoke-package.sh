#!/usr/bin/env bash
set -euo pipefail

# Test the traced bundle away from the repository's node_modules.
work=$(mktemp -d)
cleanup_package_test() {
  if [[ -n "${server_pid:-}" ]]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
  rm -rf -- "$work"
}
trap cleanup_package_test EXIT
cp -R .amplify/compute/default/app "$work/app"
cd "$work/app"
node --input-type=module <<'JS'
import sharp from 'sharp';
import assert from 'node:assert/strict';
const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } }).webp().toBuffer();
assert.equal((await sharp(image).metadata()).format, 'webp');
JS

export HOST=127.0.0.1 PORT="${SMOKE_PORT:-43872}"
export PROFILE_TABLE=stub SITE_BUCKET=stub IP_HASH_SECRET=stub TURNSTILE_SECRET=stub
node dist/server.js &
server_pid=$!
base="http://$HOST:$PORT"
for attempt in {1..50}; do
  kill -0 "$server_pid"
  if curl --silent --fail --max-time 1 "$base/search" -o search.html; then break; fi
  sleep 0.1
done
kill -0 "$server_pid"
grep -qi '<!doctype html>' search.html
for route in admin create edit/11111111-1111-4111-8111-111111111111; do
  curl --fail --silent --show-error --max-time 5 "$base/$route" -o page.html
  grep -qi '<!doctype html>' page.html
done
# Invalid IDs return locally without accessing AWS.
curl --fail --silent --show-error --max-time 5 "$base/api/search?debate=invalid" | grep -q '"debate-inactive"'
echo 'Packaged server and WebP checks passed.'
