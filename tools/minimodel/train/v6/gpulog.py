# GPU usage log: one line a minute to gpu_log.csv (restarted by its scheduled task if it dies).
import os, sys, time, subprocess
os.chdir(r"C:\Users\rsutt\sketchcraft-ai"); lock = "gpulog.lock"
if os.path.exists(lock) and time.time() - os.path.getmtime(lock) < 150: sys.exit(0)
while True:
    open(lock, "w").write(str(os.getpid()))
    try:
        o = subprocess.run(["nvidia-smi", "--query-gpu=utilization.gpu,memory.used,power.draw,temperature.gpu", "--format=csv,noheader,nounits"], capture_output=True, text=True, creationflags=0x08000000).stdout.strip()
        open("gpu_log.csv", "a").write(time.strftime("%Y-%m-%d %H:%M:%S") + "," + o.replace(" ", "") + "\n")
    except Exception: pass
    time.sleep(60)
