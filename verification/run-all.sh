#!/usr/bin/env bash
#
# Re-runs every verification step for the graph visualizer and stores the raw
# output in verification/evidence/. No commits, no `git add`.
#
# Usage (from anywhere):
#   bash verification/run-all.sh
#
# Environment:
#   VERIFY_PORT   port for the browser check (default 8876, see verify.cjs)
#   SKIP_HEAVY=1  skip the full Jest suite and the repository build (V2, V5)

set -u -o pipefail

cd "$(dirname "$0")/.." || exit 1

EVIDENCE="verification/evidence"
mkdir -p "$EVIDENCE"

FAILED=0

run_step() {
  local id="$1"
  shift
  local log="$EVIDENCE/$id.log"
  {
    printf '# command:'
    printf ' %q' "$@"
    printf '\n# cwd: %s\n# started: %s\n' "$(pwd)" "$(date -Iseconds)"
  } >"$log"
  "$@" 2>&1 | tee -a "$log"
  local status=${PIPESTATUS[0]}
  printf '# exit: %s\n' "$status" >>"$log"
  if [ "$status" -ne 0 ]; then
    FAILED=1
    echo "STEP $id FAILED with exit $status (see $log)"
  fi
}

# Same as run_step, but the log is assembled in a temporary file and moved into
# place afterwards. Commands that inspect the working tree (git diff) then see
# the log's complete previous content instead of an empty file, so repeated
# runs report a stable size for the evidence files themselves.
run_step_stable() {
  local id="$1"
  shift
  local log="$EVIDENCE/$id.log"
  local tmp
  tmp=$(mktemp)
  {
    printf '# command:'
    printf ' %q' "$@"
    printf '\n# cwd: %s\n# started: %s\n' "$(pwd)" "$(date -Iseconds)"
  } >"$tmp"
  "$@" >>"$tmp" 2>&1
  local status=$?
  printf '# exit: %s\n' "$status" >>"$tmp"
  mv "$tmp" "$log"
  cat "$log"
  if [ "$status" -ne 0 ]; then
    FAILED=1
    echo "STEP $id FAILED with exit $status (see $log)"
  fi
}

step_v5_build() {
  local before after status
  before=$(git status --porcelain -- packages/forest/package.json || true)
  npm run build
  status=$?
  after=$(git status --porcelain -- packages/forest/package.json || true)
  if [ -z "$before" ] && [ -n "$after" ]; then
    echo "# note: build rewrote packages/forest/package.json; restoring it"
    git checkout -- packages/forest/package.json
    echo "# note: restored packages/forest/package.json"
  elif [ -n "$after" ]; then
    echo "# note: packages/forest/package.json was already modified before the build; left untouched"
  fi
  echo "# git status after build:"
  git status --short
  return "$status"
}

step_v6_consumer() {
  local dir
  dir=$(mktemp -d)
  mkdir -p "$dir/node_modules"
  cp -r npm/effector "$dir/node_modules/effector"
  cat >"$dir/check.cjs" <<'EOF'
const inspector = require('effector/inspector')
const inspect = require('effector/inspect')
console.log('inspector exports:', Object.keys(inspector).sort().join(','))
console.log('mountGraph:', typeof inspector.mountGraph)
console.log('inspectGraph:', typeof inspect.inspectGraph)
EOF
  (cd "$dir" && node check.cjs)
  local status=$?
  rm -rf "$dir"
  return "$status"
}

step_v7_http() {
  local port=8875
  local base="http://127.0.0.1:${port}"
  local busy
  busy=$(curl -s -o /dev/null -w '%{http_code}' --max-time 1 "$base/" 2>/dev/null || true)
  if [ "$busy" != "000" ] && [ -n "$busy" ]; then
    echo "# port $port is already serving (status $busy); refusing to reuse it"
    return 1
  fi
  (cd examples/graph-visualizer && exec env PORT="$port" node serve.cjs) \
    >/tmp/effector-graph-serve.log 2>&1 &
  local server_pid=$!
  local ready=1
  local attempt
  for attempt in $(seq 1 50); do
    if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 1 "$base/" 2>/dev/null)" = "200" ]; then
      ready=0
      break
    fi
    sleep 0.2
  done
  echo "# server pid: $server_pid, ready: $([ "$ready" -eq 0 ] && echo yes || echo no)"
  echo "# serve log: $(tr '\n' ' ' </tmp/effector-graph-serve.log 2>/dev/null)"
  echo "== GET / =="
  curl -sS -D - -o /dev/null "$base/" || true
  echo "== GET /dist/demo.js =="
  curl -sS -D - -o /dev/null "$base/dist/demo.js" || true
  local root_code js_code traversal_code missing_code
  root_code=$(curl -s -o /dev/null -w '%{http_code}' "$base/" || true)
  js_code=$(curl -s -o /dev/null -w '%{http_code}' "$base/dist/demo.js" || true)
  traversal_code=$(curl -s -o /dev/null -w '%{http_code}' "$base/..%2f..%2fREADME.md" || true)
  missing_code=$(curl -s -o /dev/null -w '%{http_code}' "$base/missing.js" || true)
  echo "# statuses: root=$root_code demo.js=$js_code traversal=$traversal_code missing=$missing_code"
  kill "$server_pid" 2>/dev/null || true
  wait "$server_pid" 2>/dev/null || true
  [ "$ready" -eq 0 ] &&
    [ "$root_code" = "200" ] &&
    [ "$js_code" = "200" ] &&
    [ "$traversal_code" = "403" ] &&
    [ "$missing_code" = "404" ]
}

step_review_bundle() {
  cp src/effector/inspect.ts 0REVIEW/01-inspect.ts.txt
  cp src/inspector/graph.ts 0REVIEW/02-graph.ts.txt
  cp examples/graph-visualizer/verify.cjs 0REVIEW/03-verify.cjs.txt
  cp "$EVIDENCE/v1-jest-targeted.log" 0REVIEW/04-log-v1-jest-targeted.txt
  cp "$EVIDENCE/v2-jest-full.log" 0REVIEW/05-log-v2-jest-full.txt
  cp "$EVIDENCE/v3-jest-types.log" 0REVIEW/06-log-v3-jest-types.txt
  cp "$EVIDENCE/v4-eslint.log" 0REVIEW/07-log-v4-eslint.txt
  cp "$EVIDENCE/v5-build.log" 0REVIEW/08-log-v5-build.txt
  if [ -f "$EVIDENCE/v6-pack.log" ]; then
    cp "$EVIDENCE/v6-pack.log" 0REVIEW/09-log-v6-pack.txt
  fi
  cp "$EVIDENCE/v6-consumer.log" 0REVIEW/10-log-v6-consumer.txt
  cp "$EVIDENCE/v7-http.log" 0REVIEW/11-log-v7-http.txt
  cp "$EVIDENCE/v8-browser.log" 0REVIEW/12-log-v8-browser.txt
  cp src/effector/__tests__/inspect-graph-onnode.test.ts \
    0REVIEW/13-test-inspect-graph-onnode.ts.txt
  echo "# review bundle (sorts before all other paths in git diff):"
  wc -c 0REVIEW/*.txt
}

run_step v1-jest-targeted \
  npx jest --config=jest.config.js --selectProjects effector \
  --testPathPatterns='(inspect-graph-onnode|graph-visualizer)' --runInBand --verbose \
  --reporters=default

run_step v3-jest-types \
  npx jest --config=jest.config.js --selectProjects types \
  --testPathPatterns=inspect --runInBand --verbose --reporters=default

run_step v4-eslint \
  npx eslint src/effector/inspect.ts src/inspector \
  src/effector/__tests__/inspect-graph-onnode.test.ts \
  src/effector/__tests__/graph-visualizer.test.ts

if [ "${SKIP_HEAVY:-0}" = "1" ]; then
  echo "SKIP_HEAVY=1: skipping v2-jest-full and v5-build"
else
  run_step v2-jest-full npx jest --config=jest.config.js --runInBand
  run_step v5-build step_v5_build
fi

run_step v6-pack bash -lc 'cd npm/effector && npm pack --dry-run'
run_step v6-consumer step_v6_consumer

run_step v7-example-build bash -lc 'cd examples/graph-visualizer && node build.cjs'
run_step v7-http step_v7_http
run_step v8-browser bash -lc 'cd examples/graph-visualizer && npm run verify'
step_review_bundle

run_step_stable v9-git-status git status --short
run_step_stable v9-git-diff-stat git diff --stat
run_step_stable v9-git-diff-cached git diff --cached --stat
run_step_stable v9-git-untracked git ls-files --others --exclude-standard

echo
echo "== evidence files =="
ls -l "$EVIDENCE"
echo
if [ "$FAILED" -ne 0 ]; then
  echo "VERIFICATION FAILED: see $EVIDENCE/*.log"
  exit 1
fi
echo "VERIFICATION COMPLETE: all steps exited 0"
