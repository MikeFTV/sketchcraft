# Hidden restartable chain runner (pythonw). A scheduled task fires it every 20 minutes and at logon. It exits at once if a
# runner is already alive (lock heartbeat) and otherwise works through jobs/*.json in file-name order: train (resumes from the
# last checkpoint), merge, evaluate, then the next job. A job that fails 3 times is marked FAILED so the chain never stalls.
import os, sys, json, glob, time, subprocess, threading, traceback
ROOT = r"C:\Users\rsutt\sketchcraft-ai"; os.chdir(ROOT)
lock = "chain.lock"
try:
    if os.path.exists(lock) and time.time() - os.path.getmtime(lock) < 150: sys.exit(0)
except OSError: pass
def beat():
    while True:
        try: open(lock, "w").write(str(os.getpid()))
        except OSError: pass
        time.sleep(60)
threading.Thread(target=beat, daemon=True).start()
log = open("chain.log", "a", buffering=1, encoding="utf-8")
def say(*a): print(time.strftime("%Y-%m-%d %H:%M:%S"), *a, file=log, flush=True)
PY = ROOT + r"\.venv\Scripts\python.exe"
def run(script, jobfile, logname):
    with open(logname, "a", buffering=1, encoding="utf-8") as lf:
        lf.write(f"=== start {time.ctime()}\n")
        p = subprocess.Popen([PY, "-u", script, jobfile], stdout=lf, stderr=subprocess.STDOUT, creationflags=0x08000000)
        rc = p.wait(); lf.write(f"EXIT {rc} {time.ctime()}\n")
        return rc
say("chain runner start pid", os.getpid())
while True:
    todo = None
    for p in sorted(glob.glob("jobs/*.json")):
        n = os.path.basename(p)[:-5]
        if not os.path.exists(f"runs/{n}/ALLDONE") and not os.path.exists(f"runs/{n}/FAILED"):
            todo = (n, p); break
    if not todo: say("queue empty"); time.sleep(300); continue
    n, p = todo; out = f"runs/{n}"; os.makedirs(out, exist_ok=True)
    J = json.load(open(p))
    if J.get("wait_for") and not os.path.exists(J["wait_for"]): say("job", n, "waits for", J["wait_for"]); time.sleep(300); continue
    fails = int(open(f"{out}/fails").read()) if os.path.exists(f"{out}/fails") else 0
    try:
        if not os.path.exists(f"{out}/TRAIN_DONE"):
            say("train", n, "fails so far", fails); rc = run("train_job.py", p, f"train_{n}.log")
            if rc == 75: say("preempted", n); continue
            if rc != 0:
                fails += 1; open(f"{out}/fails", "w").write(str(fails)); say("train failed", n, rc)
                if fails >= 3: open(f"{out}/FAILED", "w").write("train failed 3 times")
                time.sleep(120); continue
        if not os.path.exists(f"{out}/EVAL_DONE"):
            say("eval", n); rc = run("eval_job.py", p, f"eval_{n}.log")
            if rc != 0:
                fails += 1; open(f"{out}/fails", "w").write(str(fails)); say("eval failed", n, rc)
                if fails >= 3: open(f"{out}/EVAL_DONE", "w").write("eval failed 3 times (see eval log)")
                time.sleep(120); continue
        open(f"{out}/ALLDONE", "w").write(time.ctime()); say("job done", n)
    except BaseException:
        say("runner error", traceback.format_exc()); time.sleep(120)
