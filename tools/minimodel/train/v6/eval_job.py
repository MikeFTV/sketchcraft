# After a job's training: score ALL dev rows through the engine, then run_eval on every eval set against the merged model served
# by serve.py, recording latency and peak GPU memory. Writes results/<name>/*.json and results/<name>/EVAL_SUMMARY.json.
import json, sys, os, time, subprocess, threading, shutil, glob, random, urllib.request
ROOT = r"C:\Users\rsutt\sketchcraft-ai"; os.chdir(ROOT)
J = json.load(open(sys.argv[1])); NAME = J["name"]; OUT = f"runs/{NAME}"; RES = f"results/{NAME}"; os.makedirs(RES, exist_ok=True)
MODEL = J.get("eval_model", f"{OUT}/merged")
PORT = 12000 + (abs(hash(NAME)) % 500)
peak = [0]
def gpu_peak():
    while True:
        try:
            v = int(subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"], capture_output=True, text=True).stdout.strip().split()[0]); peak[0] = max(peak[0], v)
        except Exception: pass
        time.sleep(5)
threading.Thread(target=gpu_peak, daemon=True).start()
env = dict(os.environ, MINIMODEL_ENGINE="wasm", MINIMODEL_WASM=ROOT + r"\bin\sketchcraft_web.wasm", MINIMODEL_SCRATCH=ROOT + r"\scratch", OLLAMA_HOST=f"http://127.0.0.1:{PORT}")
os.makedirs(env["MINIMODEL_SCRATCH"], exist_ok=True)
srv = subprocess.Popen([ROOT + r"\.venv\Scripts\python.exe", "serve.py", MODEL, "--port", str(PORT), "--log", f"{RES}/serve.log"], creationflags=0x08000000)
for _ in range(180):
    try: urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/version", timeout=2); break
    except Exception: time.sleep(2)
summ = {"name": NAME, "model": MODEL, "sets": {}}
# dev rows through the served model (all of them), scored by the engine
if J.get("dev_json") and J.get("dev_chat"):
    chat = {}
    for l in open(J["dev_chat"], encoding="utf-8"):
        if l.strip():
            r = json.loads(l); chat[r["id"]] = r["messages"]
    devrows = [json.loads(l) for l in open(J["dev_json"], encoding="utf-8") if l.strip()]
    gen = f"{RES}/devgen-full.jsonl"
    with open(gen, "w", encoding="utf-8") as f:
        for r in devrows:
            if r["id"] not in chat: continue
            body = {"model": NAME, "messages": chat[r["id"]][:-1], "options": {"num_predict": 900}}
            try:
                rq = urllib.request.Request(f"http://127.0.0.1:{PORT}/api/chat", data=json.dumps(body).encode(), headers={"content-type": "application/json"})
                t = json.loads(urllib.request.urlopen(rq, timeout=300).read())["message"]["content"]
            except Exception as e: t = ""
            f.write(json.dumps({"id": r["id"], "text": t}) + "\n")
    subprocess.run(["node", "mm/tools/minimodel/score_dev.mjs", J["dev_json"], gen, f"{RES}/devscore-full.json"], env=env)
    try:
        s = json.load(open(f"{RES}/devscore-full.json")); summ["dev"] = {"pass": s["pass"], "n": s["n"], "byFamily": s["byFamily"]}
    except Exception: pass
for st in J.get("sets", ["core", "new", "v5", "plans", "v6"]):
    tag = f"{NAME}-{st}"
    r = subprocess.run(["node", "mm/tools/minimodel/run_eval.mjs", "--model", NAME, "--mode", "free", "--prompt", "short", "--set", st, "--no-memory-guard", "--tag", tag], env=env, capture_output=True, text=True)
    open(f"{RES}/{tag}.out.txt", "w", encoding="utf-8").write(r.stdout + r.stderr[-2000:])
    src = f"mm/tools/minimodel/results/{tag}.json"
    if os.path.exists(src):
        shutil.copy(src, f"{RES}/{tag}.json"); summ["sets"][st] = json.load(open(src))["summary"]
summ["gpu_peak_mib_serving"] = peak[0]
json.dump(summ, open(f"{RES}/EVAL_SUMMARY.json", "w"), indent=1)
srv.terminate()
open(f"{OUT}/EVAL_DONE", "w").write(time.ctime())
print("EVAL DONE", NAME, flush=True)
