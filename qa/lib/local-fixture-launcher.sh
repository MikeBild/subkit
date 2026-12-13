#!/usr/bin/env bash
# Start the journey's loopback fixture after the Engine has bound its port.
qa_start_local_fixture() {
  local mode=${1:-service} ports
  local -a arguments
  # The OAuth fixture needs two distinct ports. Reserve both during selection.
  ports=$(python3 - "$mode" <<'PORTS'
import socket
import sys
from contextlib import ExitStack

with ExitStack() as stack:
    sockets = [stack.enter_context(socket.socket()) for _ in range(2 if sys.argv[1] == "oauth" else 1)]
    for sock in sockets:
        sock.bind(("127.0.0.1", 0))
    print(*(sock.getsockname()[1] for sock in sockets))
PORTS
)
  local oauth_port
  read -r QA_FIXTURE_PORT oauth_port <<< "$ports"
  export QA_FIXTURE_PORT QA_RECEIVER="http://127.0.0.1:$QA_FIXTURE_PORT"
  export QA_FIXTURE_ORIGIN="$QA_RECEIVER" QA_FIXTURE_LOG="$QA_RESULTS/fixture-requests.jsonl"
  export QA_FIXTURE_TOKEN_FILE="$QA_RUNTIME/fixture-token"
  openssl rand -hex 24 > "$QA_FIXTURE_TOKEN_FILE"
  : > "$QA_FIXTURE_LOG"
  arguments=("$QA_FIXTURE_PORT")
  if [[ $mode == oauth ]]; then
    arguments+=("$oauth_port")
  fi
  arguments+=("$QA_FIXTURE_LOG" "$QA_FIXTURE_TOKEN_FILE")
  if [[ $mode == oauth ]]; then
    export QA_ACCESS_TTL_SECONDS=${QA_ACCESS_TTL_SECONDS:-15}
    arguments+=("$QA_ACCESS_TTL_SECONDS")
  fi
  node "$QA_JOURNEY_DIR/fixture.mjs" "${arguments[@]}" > "$QA_RUNTIME/fixture.out" 2>&1 &
  QA_FIXTURE_PID=$!
  for _ in {1..20}; do
    if grep -q 'fixture ready' "$QA_RUNTIME/fixture.out"; then return 0; fi
    kill -0 "$QA_FIXTURE_PID" || return 1
    sleep 0.5
  done
  grep -q 'fixture ready' "$QA_RUNTIME/fixture.out"
}
