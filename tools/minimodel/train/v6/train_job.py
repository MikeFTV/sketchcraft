# SketchCraft AI v6 generic trainer (one job = one JSON file in jobs/). LoRA SFT, loss on the answer only, resumes from the
# last checkpoint, and keeps the BEST checkpoint by the synthetic-dev pass rate THROUGH THE ENGINE (not by loss):
# every eval_steps it generates answers for a fixed slice of the dev set, runs them through the wasm engine (score_dev.mjs)
# and reports eval_pass. It also stops (after saving) when a higher-priority job appears in jobs/ (preemption).
import json, sys, os, glob, time, subprocess, random, torch, datetime
from datasets import Dataset
from peft import LoraConfig
from trl import SFTTrainer, SFTConfig
from transformers import AutoTokenizer, AutoModelForCausalLM, TrainerCallback

ROOT = r"C:\Users\rsutt\sketchcraft-ai"
os.chdir(ROOT)
J = json.load(open(sys.argv[1]))
NAME = J["name"]; OUT = f"runs/{NAME}"; os.makedirs(OUT, exist_ok=True)
BASE = J["base"]

def load(p, n=None, seed=1):
    rows = [json.loads(l)["messages"] for l in open(p, encoding="utf-8") if l.strip()]
    if n and len(rows) > n:
        random.Random(seed).shuffle(rows); rows = rows[:n]
    return Dataset.from_list([{"prompt": m[:-1], "completion": m[-1:]} for m in rows])

train = load(J["train"])
dev_loss = load(J["dev_chat"], 200)
tok = AutoTokenizer.from_pretrained(BASE)
tok.padding_side = "left"
model = AutoModelForCausalLM.from_pretrained(BASE, dtype=torch.bfloat16, attn_implementation="sdpa")

# the dev slice scored through the engine: rows of dev.jsonl (checks) and the same rows of dev.chat.jsonl (prompts), by id
dev_rows = [json.loads(l) for l in open(J["dev_json"], encoding="utf-8") if l.strip()]
chat = {}
for l in open(J["dev_chat"], encoding="utf-8"):
    if l.strip():
        r = json.loads(l); chat[r["id"]] = r["messages"]
dev_rows = [r for r in dev_rows if r["id"] in chat]
random.Random(7).shuffle(dev_rows)
dev_rows = dev_rows[: J.get("score_n", 300)]
print(f"scoring slice: {len(dev_rows)} dev rows", flush=True)

def queue_head():
    names = sorted(glob.glob("jobs/*.json"))
    for p in names:
        n = os.path.basename(p)[:-5]
        if not os.path.exists(f"runs/{n}/ALLDONE") and not os.path.exists(f"runs/{n}/FAILED"):
            return n
    return None

def generate(m, batch=int(J.get("gen_batch", 24)), max_new=700):
    was = m.training
    m.eval()
    outs = {}
    order = sorted(range(len(dev_rows)), key=lambda i: sum(len(x["content"]) for x in chat[dev_rows[i]["id"]][:-1]))
    with torch.no_grad():
        for s in range(0, len(order), batch):
            idx = order[s:s + batch]
            texts = [tok.apply_chat_template(chat[dev_rows[i]["id"]][:-1], add_generation_prompt=True, tokenize=False) for i in idx]
            enc = tok(texts, return_tensors="pt", padding=True).to(m.device)
            g = m.generate(**enc, max_new_tokens=max_new, do_sample=False, pad_token_id=tok.pad_token_id or tok.eos_token_id, use_cache=True)
            for k, i in enumerate(idx):
                outs[dev_rows[i]["id"]] = tok.decode(g[k][enc["input_ids"].shape[1]:], skip_special_tokens=True)
    if was: m.train()
    return outs

class EnginePass(TrainerCallback):
    def __init__(self): self.trainer = None; self.best = -1
    def on_evaluate(self, args, state, control, metrics=None, **kw):
        t0 = time.time()
        outs = generate(self.trainer.model)
        step = state.global_step
        gen = f"{OUT}/devgen-{step}.jsonl"
        with open(gen, "w", encoding="utf-8") as f:
            for k, v in outs.items(): f.write(json.dumps({"id": k, "text": v}) + "\n")
        rep = f"{OUT}/devscore-{step}.json"
        env = dict(os.environ, MINIMODEL_ENGINE="wasm", MINIMODEL_WASM=ROOT + r"\bin\sketchcraft_web.wasm", MINIMODEL_SCRATCH=ROOT + r"\scratch")
        os.makedirs(env["MINIMODEL_SCRATCH"], exist_ok=True)
        r = subprocess.run(["node", "mm/tools/minimodel/score_dev.mjs", J["dev_json"], gen, rep], env=env, capture_output=True, text=True, timeout=3600)
        try: s = json.load(open(rep))
        except Exception: print("score failed", r.stdout[-500:], r.stderr[-500:], flush=True); s = {"pass": 0, "n": 1}
        rate = s["pass"] / max(1, s["n"])
        if metrics is not None: metrics["eval_pass"] = rate
        print(f"DEVPASS step {step}: {s['pass']}/{s['n']} = {rate:.4f} (gen+score {time.time()-t0:.0f}s) families {json.dumps(s.get('byFamily', {}))[:600]}", flush=True)

class Preempt(TrainerCallback):
    def on_step_end(self, args, state, control, **kw):
        if state.global_step % 25 == 0 and queue_head() not in (NAME, None):
            print("PREEMPTED by", queue_head(), "at step", state.global_step, flush=True)
            control.should_save = True; control.should_training_stop = True

cfg = SFTConfig(
    output_dir=OUT, num_train_epochs=J["epochs"], per_device_train_batch_size=J["bs"], gradient_accumulation_steps=J["ga"],
    learning_rate=J["lr"], lr_scheduler_type="cosine", warmup_steps=J.get("warmup", 50), bf16=True, logging_steps=20,
    eval_strategy="steps", eval_steps=J["eval_steps"], save_strategy="steps", save_steps=J["eval_steps"], save_total_limit=3,
    load_best_model_at_end=True, metric_for_best_model="eval_pass", greater_is_better=True, max_length=J.get("max_len", 2048),
    completion_only_loss=True, gradient_checkpointing=J.get("gc", True), report_to="none", seed=1,
    per_device_eval_batch_size=4, dataloader_num_workers=0,
)
lora = LoraConfig(r=J.get("r", 32), lora_alpha=J.get("r", 32) * 2, lora_dropout=0.05, task_type="CAUSAL_LM",
                  target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"])
ep = EnginePass()
tr = SFTTrainer(model=model, args=cfg, train_dataset=train, eval_dataset=dev_loss, processing_class=tok, peft_config=lora, callbacks=[ep, Preempt()])
ep.trainer = tr
if J.get("max_steps_debug"): tr.args.max_steps = J["max_steps_debug"]
tr.train(resume_from_checkpoint=bool(glob.glob(f"{OUT}/checkpoint-*")))
if queue_head() not in (NAME, None) and not os.path.exists(f"{OUT}/TRAIN_DONE") and tr.state.global_step < tr.state.max_steps:
    print("exiting for preemption", flush=True); sys.exit(75)
tr.save_model(f"{OUT}/best-adapter")
merged = tr.model.merge_and_unload()
merged.save_pretrained(f"{OUT}/merged", safe_serialization=True)
tok.padding_side = "right"; tok.save_pretrained(f"{OUT}/merged")
json.dump({"best_metric": tr.state.best_metric, "best_checkpoint": tr.state.best_model_checkpoint, "steps": tr.state.global_step, "log": tr.state.log_history[-60:]}, open(f"{OUT}/train_summary.json", "w"))
open(f"{OUT}/TRAIN_DONE", "w").write(time.ctime())
print("DONE", tr.state.best_metric, tr.state.best_model_checkpoint, flush=True)
