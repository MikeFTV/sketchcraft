#!/bin/bash
# deploy harness + scripts to pc-11
set -e
W=/Users/jasonsutter/Documents/Companies/sketchcraft/sketchcraft/.claude/worktrees/ai-v6
P=/private/tmp/claude-501/v6
rm -rf $P/pk && mkdir -p $P/pk/tools $P/pk/app/src
rsync -a --exclude results --exclude data $W/tools/minimodel $P/pk/tools/
cp $W/app/src/wasmengine.ts $W/app/src/wasi.ts $P/pk/app/src/
cp $P/pc/score_dev.mjs $P/pk/tools/minimodel/
(cd $P/pk && rm -f ../mm.zip && zip -qr ../mm.zip tools app)
scp -q $P/mm.zip $P/pc/*.py rsutter@pc-11.local:C:/Users/rsutt/sketchcraft-ai/
scp -q $W/.target-wasm/wasm32-wasip1/release/sketchcraft_web.wasm rsutter@pc-11.local:C:/Users/rsutt/sketchcraft-ai/bin/
ssh rsutter@pc-11.local "cd C:\Users\rsutt\sketchcraft-ai && tar -xf mm.zip -C mm && mkdir jobs runs results scratch 2>nul & echo deployed" 2>&1 | grep -v "WARN\|^\*\*"
