#!/bin/sh
# vendor/anthropic.js: Anthropic's own library in one file for the browser, fetched by ui/ownkey.js only when a player uses a Claude key of his own. sh tools/vendor.sh [version]
set -e; V=${1:-1.25.0}; D=$(mktemp -d); H=$(cd "$(dirname "$0")/.." && pwd); cd "$D"; npm init -y >/dev/null; npm i --silent "@anthropic-ai/sdk@$V" esbuild@0.28.2
printf "export { default } from '@anthropic-ai/sdk';\nexport { betaTool } from '@anthropic-ai/sdk/helpers/beta/json-schema';\n" > in.js
npx esbuild in.js --bundle --format=esm --platform=browser --minify --legal-comments=none --banner:js="/* @anthropic-ai/sdk $V, Copyright Anthropic, PBC; licenses in vendor/LICENSES.txt; bundled for the browser by tools/vendor.sh, not changed */" --outfile="$H/vendor/anthropic.js"
: > "$H/vendor/LICENSES.txt"; for p in @anthropic-ai/sdk @opentelemetry/api standardwebhooks @stablelib/base64 fast-sha256; do printf '======== %s\n\n' "$p" >> "$H/vendor/LICENSES.txt"; cat node_modules/$p/LICENSE* >> "$H/vendor/LICENSES.txt" 2>/dev/null || node -p "'License: '+require('./node_modules/$p/package.json').license" >> "$H/vendor/LICENSES.txt"; printf '\n\n' >> "$H/vendor/LICENSES.txt"; done
