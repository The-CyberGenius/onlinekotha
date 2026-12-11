#!/usr/bin/env bash
# Executed from the pinned commit, with the production lock already held.
set -euo pipefail
umask 077
target=$1
old=$(git rev-parse HEAD)
[[ $(git branch --show-current) == main && $(git rev-parse origin/main) == "$target" ]]
git merge-base --is-ancestor "$old" "$target"
clean() { local status; status=$(git status --porcelain) && [[ -z $status ]]; }
clean || { echo 'Production tree has local changes. Review before deploying.'; exit 1; }
[[ -d node_modules && ! -L node_modules && -f .env ]]
pid=$(pm2 pid kotha)
[[ $pid =~ ^[1-9][0-9]*$ ]]
previous_node=$(readlink -f "/proc/$pid/exe")
[[ -x $previous_node ]]
mkdir -p backups
stage=$(mktemp -d "$PWD/backups/release.XXXXXXXX")
rollback=0
finish() {
  local code=$?
  trap - EXIT
  if (( rollback )); then
    echo 'Deployment failed. Restoring prior code and dependencies.'
    if [[ $(git rev-parse HEAD) != "$old" ]]; then
      (umask 022; git reset --keep "$old")
    fi
    if [[ -d $stage/previous ]]; then
      if [[ -e node_modules ]]; then mv node_modules "$stage/failed"; fi
      mv "$stage/previous" node_modules
      restart "$previous_node"
      verify "$previous_node"
      pm2 save >/dev/null
    fi
  fi
  rm -rf -- "$stage"
  exit "$code"
}
trap finish EXIT
trap 'exit 1' INT TERM
restart() {
  printf 'module.exports={apps:[{name:"kotha",script:"server.js",exec_interpreter:"%s"}]};\n' "$1" > "$stage/runtime.config.js"
  pm2 restart "$stage/runtime.config.js" --only kotha >/dev/null
}
verify() {
  local current
  current=$(pm2 pid kotha)
  [[ $current =~ ^[1-9][0-9]*$ ]]
  [[ $(readlink -f "/proc/$current/exe") == "$1" ]]
  for n in {1..15}; do
    if curl -fsS --max-time 3 "http://127.0.0.1:$port/healthz" 2>/dev/null |
      python3 -c 'import json,sys; sys.exit(json.load(sys.stdin).get("ok") is not True)' 2>/dev/null; then break; fi
    if [[ $n == 15 ]]; then return 1; fi
    sleep 2
  done
  bash "$stage/app/scripts/health.sh" public
  sleep 5
  [[ $(pm2 pid kotha) == "$current" ]]
}
port=$(pm2 jlist | python3 -c 'import json,sys; print(int(next(p for p in json.load(sys.stdin) if p["name"]=="kotha")["pm2_env"].get("PORT") or 3000))')
mkdir "$stage/app"
git archive "$target" | tar -x -C "$stage/app"
python3 "$stage/app/scripts/snapshot.py"
# Keep the OS runtime and PM2 daemon unchanged. Install into an isolated directory.
[[ $(df -Pk . | awk 'END{print $4}') -gt 1048576 ]]
arch=$(node -p 'process.arch')
[[ $arch == x64 || $arch == arm64 ]]
npm install --prefix "$stage/runtime" --no-audit --no-fund --ignore-scripts "node-linux-$arch@24"
runtime="$stage/runtime/node_modules/node-linux-$arch/bin"
(
  umask 022
  export PATH="$runtime:$PATH"
  cd "$stage/app"
  node -v
  npm ci --omit=dev --no-audit --no-fund --engine-strict
  node -e "new (require('better-sqlite3'))(':memory:').close(); require('geoip-lite').lookup('8.8.8.8')"
  cp "$runtime/node" node_modules/.kotha-node
)
clean
[[ $(git rev-parse HEAD) == "$old" ]]
rollback=1
(umask 022; git merge --ff-only --no-overwrite-ignore "$target")
mv node_modules "$stage/previous"
mv "$stage/app/node_modules" node_modules
restart "$PWD/node_modules/.kotha-node"
verify "$PWD/node_modules/.kotha-node"
pm2 save >/dev/null
rollback=0
echo "Verified release $target"
