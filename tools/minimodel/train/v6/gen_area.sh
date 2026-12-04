#!/bin/bash
# usage: gen_area.sh AREA N SEED
W=/Users/jasonsutter/Documents/Companies/sketchcraft/sketchcraft/.claude/worktrees/ai-v6/tools/minimodel
D=/private/tmp/claude-501/v6/data
export SKETCHCRAFT_BIN=$W/../../.target/release/sketchcraft MINIMODEL_SCRATCH=/private/tmp/claude-501/v6/scratch-gen
mkdir -p $D $MINIMODEL_SCRATCH; cd $W
exec node gen_data.mjs --templates v6 --area $1 --n $2 --seed $3 --jobs ${JOBS:-3} --dev-every 20 --out $D/$1 > $D/$1.log 2>&1
