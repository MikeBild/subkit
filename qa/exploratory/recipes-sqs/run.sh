#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
out=$(realpath -m "${1:?Supply an empty output directory}")
tmp=$(mktemp -d)
name="subkit-sqs-${tmp##*.}"
name=${name,,}
image=softwaremill/elasticmq-native:1.6.14
cleanup(){
  status=$?
  trap - EXIT
  if docker inspect "$name" >/dev/null 2>&1; then docker rm -fv "$name" >/dev/null || status=1; fi
  remaining=$(docker ps -aq --filter "label=qa.sqs=$name" | wc -l)
  jq -n --argjson remaining "$remaining" --argjson status "$status" \
    '{elasticmq_remaining_containers:$remaining,exit_code:$status}' >"$out/elasticmq-cleanup.json"
  rm -rf "$tmp"
  (( remaining == 0 )) || status=1
  exit "$status"
}
test ! -d "$out" || test -z "$(ls -A "$out")"
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
docker run -d --name "$name" --label "qa.sqs=$name" -p "127.0.0.1:$port:9324" "$image" >/dev/null
export QA_SQS_ORIGIN="http://127.0.0.1:$port"
docker image inspect "$image" --format '{{json .RepoDigests}}' >"$tmp/image.json"
export QA_SQS_IMAGE_RECEIPT="$tmp/image.json"
for _ in $(seq 1 30); do
  if curl --noproxy '*' -fsS -H 'content-type: application/x-amz-json-1.0' -H 'x-amz-target: AmazonSQS.ListQueues' --data '{}' "$QA_SQS_ORIGIN/" >/dev/null 2>&1; then break; fi
  sleep 1
done
curl --noproxy '*' -fsS -H 'content-type: application/x-amz-json-1.0' -H 'x-amz-target: AmazonSQS.ListQueues' --data '{}' "$QA_SQS_ORIGIN/" >/dev/null
bash "$root/qa/exploratory/installed-cockpit-positive/run.sh" "$out" "$here/journey.mjs"
