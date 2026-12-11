#!/usr/bin/env bash
set -euo pipefail
url=https://www.onlinekotha.com
check_http() {
  curl -fsS --max-time 10 "$url/healthz" | python3 -c 'import json,sys; sys.exit(json.load(sys.stdin).get("ok") is not True)' &&
    [[ $(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$url/") == 200 ]]
}
for attempt in 1 2 3; do
  if check_http; then break; fi
  if [[ $attempt == 3 ]]; then echo 'Public health check failed'; exit 1; fi
  sleep 5
done
echo 'Homepage HTTP 200 and /healthz OK'
if [[ ${1:-} == public ]]; then exit 0; fi
systemctl is-active --quiet nginx
pm2 jlist | python3 -c '
import json,sys
[p]=[p for p in json.load(sys.stdin) if p["name"]=="kotha"]
e=p["pm2_env"]
print("PM2",e["status"],"restarts",e["restart_time"],"RSS MiB",p["monit"]["memory"]//1048576,"Node",e.get("node_version"))
sys.exit(e["status"]!="online" or e.get("unstable_restarts",0)>0)'
python3 - <<'PY'
import os, shutil, time
from pathlib import Path
disk = shutil.disk_usage('.')
mem = {row.split(':')[0]: int(row.split()[1]) for row in open('/proc/meminfo') if row.startswith(('MemTotal:', 'MemAvailable:'))}
load = os.getloadavg()[1] / (os.cpu_count() or 1)
free = mem['MemAvailable']/mem['MemTotal']
def cpu():
    stats = list(map(int, open('/proc/stat').readline().split()[1:9]))
    return sum(stats), sum(stats[3:5])
a,b=cpu()
time.sleep(1)
c,d=cpu()
print(f'CPU {1-(d-b)/max(1,c-a):.1%}, 5m load/core {load:.2f}, RAM available {free:.1%}, disk free {disk.free/disk.total:.1%}')
last=max((p.stat().st_mtime for p in Path('backups/snapshots').glob('*/complete')),default=0)
if time.time()-last>36*3600:
    raise SystemExit('No recent verified backup')
if disk.free/disk.total<.15 or free<.08 or load>2:
    raise SystemExit('Resource threshold exceeded')
PY
