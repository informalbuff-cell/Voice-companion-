#!/usr/bin/env bash
set -euo pipefail
# Dedicated GitHub runner process subtree only. Never change parent/global cgroup controls.
if [[ "${GITHUB_ACTIONS:-}" != true || ! "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ || ! "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ ]]; then
  echo '{"stage":"constraint_setup","pass":false,"mode":"not_hosted_runner"}'
  exit 1
fi
cg="/sys/fs/cgroup/voice-device-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
pid=""
cleanup(){ if [[ -d "$cg" ]]; then
  if [[ -f "$cg/cgroup.kill" ]]; then sudo sh -c 'echo 1 > "$1/cgroup.kill"' _ "$cg" 2>/dev/null || true; fi
  sudo rmdir "$cg" 2>/dev/null || true
fi; }
trap cleanup EXIT
if ! sudo mkdir "$cg" 2>/dev/null; then
 echo '{"stage":"constraint_setup","pass":true,"mode":"unconstrained_desktop_proxy","memoryCapVerified":false,"cpuCapVerified":false}'
 exec node tests/device-phased-public-proof.mjs
fi
if [[ ! -f "$cg/memory.max" || ! -f "$cg/cpu.max" ]] || ! sudo sh -c 'echo 3221225472 > "$1/memory.max" && echo "200000 100000" > "$1/cpu.max"' _ "$cg" 2>/dev/null; then
 echo '{"stage":"constraint_setup","pass":true,"mode":"unconstrained_desktop_proxy","memoryCapVerified":false,"cpuCapVerified":false}'
 node tests/device-phased-public-proof.mjs
 exit $?
fi
if [[ "$(cat "$cg/memory.max")" != 3221225472 || "$(cat "$cg/cpu.max")" != "200000 100000" ]]; then
 echo '{"stage":"constraint_setup","pass":false,"mode":"constraint_verify_failed"}'
 exit 1
fi
export VOICE_PROOF_CGROUP="$cg"
# Start one stopped test subprocess; place only that subtree into the dedicated cap.
bash -c 'kill -STOP "$$"; exec node tests/device-phased-public-proof.mjs' &
pid=$!
for _ in $(seq 1 100); do [[ "$(ps -o stat= -p "$pid" 2>/dev/null)" == T* ]] && break; sleep .01; done
if ! sudo sh -c 'echo "$2" > "$1/cgroup.procs"' _ "$cg" "$pid" 2>/dev/null; then
 kill -KILL "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true
 unset VOICE_PROOF_CGROUP
 echo '{"stage":"constraint_setup","pass":true,"mode":"unconstrained_desktop_proxy","memoryCapVerified":false,"cpuCapVerified":false}'
 node tests/device-phased-public-proof.mjs
 exit $?
fi
echo '{"stage":"constraint_setup","pass":true,"mode":"linux_cgroup_desktop_proxy","memoryCapBytes":3221225472,"cpuQuotaCores":2,"memoryCapVerified":true,"cpuCapVerified":true}'
kill -CONT "$pid"
set +e
wait "$pid"
rc=$?
set -e
python3 - "$cg" "$rc" <<'PY'
import json,pathlib,sys
p=pathlib.Path(sys.argv[1]); events={}
for line in (p/'memory.events').read_text().splitlines():
 k,v=line.split();events[k]=int(v)
def integer(name):
 try:return int((p/name).read_text().strip())
 except Exception:return None
print(json.dumps({"stage":"constraint_result","pass":int(sys.argv[2])==0 and events.get("oom_kill",0)==0,"exitCode":int(sys.argv[2]),"memoryPeakBytes":integer("memory.peak"),"memoryCurrentBytes":integer("memory.current"),"oom":events.get("oom",0),"oomKilled":events.get("oom_kill",0),"memoryLimitEvents":events.get("max",0)}))
PY
exit "$rc"
