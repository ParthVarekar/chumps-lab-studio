#!/usr/bin/env bash
# Rebuild the demo recordings and re-run the product's own analysis on the demo projects.
set -e
cd "$(dirname "$0")/../.."
PY=/d/ChumpsLabStudio/envs/sidecar/Scripts/python.exe; TSX="node node_modules/tsx/dist/cli.mjs"; ROOT=/d/ChumpsLabStudio/projects
$TSX promo/scripts/demo-footage.mts
for n in rocket-countdown:countdown launch-site:leak; do
  p=${n%%:*}; f=${n##*:}
  rm -rf "$ROOT/$p"
  node app/cli/cls.mts new "$p" --preset yt1080 --media "D:/ChumpsLabStudio/promo/demo/$f.mp4" > /dev/null
  (cd sidecar && PYTHONPATH=src $PY -m cls_sidecar.ocr "D:/ChumpsLabStudio/projects/$p/media/$f.mp4" --out "D:/ChumpsLabStudio/projects/$p/ocr.json" --step $([ $f = leak ] && echo 3 || echo 0.5) 2>&1 | tail -1)
done
$TSX promo/scripts/demo-project.mts | head -c 60; echo
curl -s -m 90 -X POST http://127.0.0.1:4173/api/v2/smartzoom/propose -H "X-Studio: 1" -H "Content-Type: application/json" -d '{"dir":"D:/ChumpsLabStudio/projects/rocket-countdown"}' | $PY -c "
import json,sys
d=json.load(sys.stdin); print(d.get('error',''))
for p in d.get('proposals',[]): print(p['start'],p['end'],p['score'],p['cueText'],'->',p['targetText'])"
