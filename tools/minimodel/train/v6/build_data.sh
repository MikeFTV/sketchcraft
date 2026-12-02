#!/bin/bash
# build the v6 training data: one generator run per area (own seed), then to_chat and mix with the v5 mix.
W=/Users/jasonsutter/Documents/Companies/sketchcraft/sketchcraft/.claude/worktrees/ai-v6/tools/minimodel
D=/private/tmp/claude-501/v6/data
export SKETCHCRAFT_BIN=$W/../../.target/release/sketchcraft MINIMODEL_SCRATCH=/private/tmp/claude-501/v6/scratch-gen
mkdir -p $D $MINIMODEL_SCRATCH
cd $W
JOBS=${JOBS:-3}
run() { # area n seed
  node gen_data.mjs --templates v6 --area $1 --n $2 --seed $3 --jobs $JOBS --dev-every 20 --out $D/$1 > $D/$1.log 2>&1 &
}
run v6model ${N_MODEL:-12000} 6101
run v6arch  ${N_ARCH:-9500}  6201
run v6scene ${N_SCENE:-6000} 6301
run v6wood  ${N_WOOD:-4500}  6401
run v6layout ${N_LAYOUT:-7500} 6501
run v6ctx   ${N_CTX:-15000}  6601
wait
echo gen done
