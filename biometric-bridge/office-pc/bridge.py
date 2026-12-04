"""
SVM EdTech biometric bridge (runs on the office computer, on the same network as the devices).
Reads the punch records of each device and sends the new ones to the school's ERP.
It only READS the devices: it never clears or changes anything on them.

  python bridge.py --test    show what each device holds, send nothing
  python bridge.py --once    read all devices and send new punches (used by the scheduled task)
  python bridge.py --loop    keep running and repeat every few minutes
"""
import json, os, sys, time, datetime, urllib.request, urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG_FILE = os.path.join(HERE, "config.json")
STATE_FILE = os.path.join(HERE, "state.json")
LOG_FILE = os.path.join(HERE, "bridge.log")
BATCH = 400
IST = "+05:30"

def log(msg):
    line = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S ") + msg
    print(line)
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(line + "\n")
        if os.path.getsize(LOG_FILE) > 500_000:
            with open(LOG_FILE, "r", encoding="utf-8") as f:
                tail = f.readlines()[-2000:]
            with open(LOG_FILE, "w", encoding="utf-8") as f:
                f.writelines(tail)
    except Exception:
        pass

def load_json(path, default):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default

def post(url, body, key):
    data = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST", headers={"Content-Type": "application/json", "Accept": "application/json", "x-biometric-api-key": key, "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) SVM-Biometric-Helper/1.1"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        raw = ""
        try:
            raw = e.read().decode("utf-8", "replace")
            msg = json.loads(raw).get("error", "")
        except Exception:
            msg = "(not from the ERP: %s)" % " ".join(raw.split())[:160]
        raise RuntimeError("the ERP answered %s %s" % (e.code, msg))

def read_device(dev, timeout=10):
    from zk import ZK
    conn = None
    try:
        zk = ZK(dev["ip"], port=int(dev.get("port", 4370)), timeout=timeout, password=int(dev.get("password", 0)), force_udp=False, ommit_ping=True)
        conn = zk.connect()
        users = conn.get_users()
        recs = conn.get_attendance()
        return users, recs
    finally:
        try:
            if conn:
                conn.disconnect()
        except Exception:
            pass

def pick_new(recs, start_date, last_iso, now=None):
    """Punches on/after the start date, newer than the last one sent, and not in the future (a wrong device clock)."""
    now = now or datetime.datetime.now()
    start = datetime.datetime.strptime(start_date, "%Y-%m-%d") if start_date else None
    last = datetime.datetime.fromisoformat(last_iso) if last_iso else None
    out, future = [], 0
    for r in recs:
        ts = r.timestamp
        if start and ts < start:
            continue
        if last and ts <= last:
            continue
        if ts > now + datetime.timedelta(minutes=10):
            future += 1
            continue
        out.append(r)
    out.sort(key=lambda r: r.timestamp)
    return out, future

def run_once(cfg, send=True):
    erp = cfg["erpUrl"].rstrip("/")
    key = cfg.get("apiKey", "")
    if send and (not key or "PASTE" in key):
        log("The connection key is missing in config.json. Make it in the ERP (Staff > Attendance > Biometric Sync) and paste it there.")
        return False
    state = load_json(STATE_FILE, {})
    ok_all = True
    for dev in cfg["devices"]:
        name = dev["name"]
        try:
            users, recs = read_device(dev)
        except Exception as e:
            log("%s (%s): could not read the device: %s" % (name, dev["ip"], e))
            ok_all = False
            continue
        new, future = pick_new(recs, cfg.get("startDate", ""), state.get(name))
        log("%s: %d users, %d punches on the device, %d new%s" % (name, len(users), len(recs), len(new), (", %d ignored (time in the future)" % future) if future else ""))
        if not send:
            for r in new[:5]:
                log("   sample: id=%s time=%s" % (r.user_id, r.timestamp))
            continue
        try:
            post(erp + "/api/biometric/users", {"deviceSerial": name, "users": [{"deviceUserId": str(u.user_id), "name": u.name} for u in users]}, key)
            names = {str(u.user_id): u.name for u in users}
            for i in range(0, len(new), BATCH):
                chunk = new[i:i + BATCH]
                res = post(erp + "/api/biometric/punches", {"deviceSerial": name, "punches": [
                    {"deviceUserId": str(r.user_id), "timestamp": r.timestamp.strftime("%Y-%m-%dT%H:%M:%S") + IST, "name": names.get(str(r.user_id), "")} for r in chunk]}, key)
                state[name] = chunk[-1].timestamp.isoformat()
                with open(STATE_FILE, "w", encoding="utf-8") as f:
                    json.dump(state, f)
                log("   sent %d punches (matched %s, not matched %s, marked %s)" % (len(chunk), res.get("matched"), res.get("unmatched"), res.get("marked")))
        except Exception as e:
            log("%s: could not send to the ERP: %s. It will be tried again next time." % (name, e))
            ok_all = False
    return ok_all

def main():
    cfg = load_json(CONFIG_FILE, None)
    if not cfg or not cfg.get("devices") or not cfg.get("erpUrl"):
        log("config.json is missing or incomplete.")
        return 1
    mode = "test" if "--test" in sys.argv else "loop" if "--loop" in sys.argv else "once"
    if mode == "test":
        run_once(cfg, send=False)
        return 0
    if mode == "once":
        return 0 if run_once(cfg) else 2
    every = max(1, int(cfg.get("intervalMinutes", 5)))
    log("Running every %d minute(s). Close this window to stop." % every)
    while True:
        run_once(cfg)
        time.sleep(every * 60)

if __name__ == "__main__":
    sys.exit(main())
