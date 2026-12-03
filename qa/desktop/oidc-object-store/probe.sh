#!/usr/bin/env bash
# Source this helper from a job-scoped fixture that owns the supplied loopback port.
s3_request() {
  local method=$1 path=$2 output=$3
  shift 3
  curl --silent --show-error --noproxy '*' --max-time 10 \
    --aws-sigv4 'aws:amz:us-east-1:s3' --user "$QA_OIDC_S3_ACCESS:$QA_OIDC_S3_SECRET" \
    --request "$method" --output "$output" --write-out '%{http_code}' \
    "$@" "http://127.0.0.1:$QA_OIDC_S3_PORT$path"
}

s3_roundtrip() {
  local scratch=$1 receipt=$2 create put get delete missing expected observed key
  key="/subkit/qa-$(openssl rand -hex 12)"
  create=$(s3_request PUT /subkit "$scratch/reply")
  [[ "$create" == 200 ]]
  printf 'SubKit portable object store receipt\n' > "$scratch/sent"
  openssl rand 64 >> "$scratch/sent"
  put=$(s3_request PUT "$key" "$scratch/reply" --data-binary "@$scratch/sent")
  [[ "$put" == 200 ]]
  get=$(s3_request GET "$key" "$scratch/received")
  [[ "$get" == 200 ]]
  cmp "$scratch/sent" "$scratch/received"
  expected=$(rustfs_sha256 "$scratch/sent")
  observed=$(rustfs_sha256 "$scratch/received")
  delete=$(s3_request DELETE "$key" "$scratch/reply")
  [[ "$delete" == 204 ]]
  missing=$(s3_request GET "$key" "$scratch/reply")
  [[ "$missing" == 404 ]]
  jq -n --argjson bucket "$create" --argjson put "$put" --argjson get "$get" --argjson delete "$delete" \
    --argjson after_delete "$missing" --arg expected "$expected" --arg observed "$observed" \
    --argjson bytes "$(wc -c < "$scratch/sent")" \
    '{signing:"AWS SigV4",bucket:$bucket,put:$put,get:$get,delete:$delete,after_delete:$after_delete,bytes:$bytes,
      sent_sha256:$expected,received_sha256:$observed,byte_match:($expected==$observed)}' > "$receipt"
}
