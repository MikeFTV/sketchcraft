#!/bin/bash
# join the per-area generator outputs into the v6 training + dev data. Usage: finish_data.sh area1 area2 ...
set -e
W=/Users/jasonsutter/Documents/Companies/sketchcraft/sketchcraft/.claude/worktrees/ai-v6/tools/minimodel
P=/private/tmp/claude-501/v6
D=$P/data; O=$P/final; mkdir -p $O; cd $W
export SKETCHCRAFT_BIN=$W/../../.target/release/sketchcraft
for a in "$@"; do
  for s in train dev; do
    node -e '
const fs=require("fs");const [a,s,D]=process.argv.slice(1);
const rows=fs.readFileSync(`${D}/${a}/${s}.jsonl`,"utf8").trim().split("\n").map(l=>JSON.parse(l));
fs.writeFileSync(`${D}/${a}/${s}.u.jsonl`,rows.map(r=>JSON.stringify({...r,id:a+"-"+r.id})).join("\n")+"\n");' $a $s $D
    node to_chat.mjs $D/$a/$s.u.jsonl $D/$a/$s.chat.jsonl
  done
  node gen_data.mjs --check $D/$a/train.u.jsonl | tail -1
done
TR=""; for a in "$@"; do TR="$TR $D/$a/train.chat.jsonl"; done
node mix.mjs --out $O/train.chat.jsonl $P/v5data/train.chat.jsonl $TR | tail -25
node -e '
const fs=require("fs");const [P,...areas]=process.argv.slice(1);
const dev=[],chat=[];
for(const a of areas){
  const rows=fs.readFileSync(`${P}/data/${a}/dev.u.jsonl`,"utf8").trim().split("\n");
  const ch=fs.readFileSync(`${P}/data/${a}/dev.chat.jsonl`,"utf8").trim().split("\n");
  dev.push(...rows);chat.push(...ch);
}
const old=fs.readFileSync(`${P}/dev5.jsonl`,"utf8").trim().split("\n"), oldc=fs.readFileSync(`${P}/dev5.chat.jsonl`,"utf8").trim().split("\n");
const train=new Set(fs.readFileSync(`${P}/final/train.chat.jsonl`,"utf8").trim().split("\n").map(l=>JSON.parse(l).messages[1].content.toLowerCase()));
let k=0;for(let i=0;i<old.length;i++){ if(i%4!==0)continue; const c=JSON.parse(oldc[i]); if(train.has(c.messages[1].content.toLowerCase()))continue; dev.push(old[i]);chat.push(oldc[i]);k++; }
fs.writeFileSync(`${P}/final/dev.jsonl`,dev.join("\n")+"\n");fs.writeFileSync(`${P}/final/dev.chat.jsonl`,chat.join("\n")+"\n");
console.log("dev rows",dev.length,"(old regression rows",k+")");' $P "$@"
wc -l $O/*.jsonl
