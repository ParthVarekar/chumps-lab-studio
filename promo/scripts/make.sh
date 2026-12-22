#!/usr/bin/env bash
# The whole film: build it, photograph its own timeline, build it again with that picture. Usage: promo/scripts/make.sh [fps]
set -e
cd "$(dirname "$0")/../.."
FPS=${1:-60}; T="node node_modules/tsx/dist/cli.mjs"
$T promo/scripts/build.mts --fps "$FPS" 2>&1 | grep -E "✗|!|^[0-9]+:|rror|refused" || true
$T promo/scripts/capture.mts self 2>&1 | grep -vi "assert"
$T promo/scripts/build.mts --fps "$FPS" 2>&1 | grep -E "✗|!|^[0-9]+:[0-9]+ \(|rror|refused" || true
