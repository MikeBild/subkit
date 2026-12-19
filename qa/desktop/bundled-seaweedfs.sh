#!/usr/bin/env bash
# Shared portable service path for the bundled server fixture.
record_seaweedfs_early_exit() {
  local phase=$1 child_exit=0
  wait "$s3_pid" || child_exit=$?
  s3_pid=
  remove_bundled_seaweedfs_sockets
  if [[ -n "${QA_RUNTIME:-}" && -d "$QA_RUNTIME/evidence" ]]; then
    python3 qa/desktop/seaweedfs-startup-diagnostic.py "$root/logs/s3.log" "$QA_RUNTIME/evidence" "$child_exit" "$phase"
  fi
}

# SeaweedFS binds gRPC Unix sockets in -grpc.localSocketDir. Below a deep fixture root such as
# <workspace>/.journeys/run/desktop-nightly/bundled-server-oidc the socket paths exceed the Unix
# socket path limit (104 bytes on macOS) and SeaweedFS exits 255 (#1578). The folder therefore
# lives under a short, unique, private /tmp path owned by this start and removed by its owner.
remove_bundled_seaweedfs_sockets() {
  if [[ -n "${seaweedfs_socket_dir:-}" ]]; then
    rm -rf "$seaweedfs_socket_dir"
    seaweedfs_socket_dir=
  fi
}

start_bundled_seaweedfs() {
mkdir -p "$root/s3"
remove_bundled_seaweedfs_sockets
seaweedfs_socket_dir="$(mktemp -d /tmp/sk-weed.XXXXXX)"
chmod 700 "$seaweedfs_socket_dir"
cat > "${root}/config/seaweed-s3.json" <<EOF
{"identities":[{"name":"subkit","credentials":[{"accessKey":"${s3_access}","secretKey":"${s3_secret}"}],"actions":["Admin","Read","Write","List","Tagging"]}]}
EOF
"${s3}" server -dir="${root}/s3" -ip=127.0.0.1 -ip.bind=127.0.0.1 \
  -master.port="${master_port}" -master.port.grpc="${master_grpc_port}" \
  -volume.port="${volume_port}" -volume.port.grpc="${volume_grpc_port}" \
  -filer.port="${filer_port}" -filer.port.grpc="${filer_grpc_port}" \
  -master.volumePreallocate=false -master.telemetry=false -grpc.localSocketDir="$seaweedfs_socket_dir" \
  -s3 -s3.port="${s3_port}" -s3.port.grpc="${s3_grpc_port}" -s3.port.iceberg=0 -s3.port.lance=0 \
  -s3.config="${root}/config/seaweed-s3.json" >"${root}/logs/s3.log" 2>&1 &
s3_pid=$!
# The filer can serve HTTP before the S3 listener or the volume is ready.
local listeners port ready attempt
for attempt in $(seq 1 45); do
  kill -0 "$s3_pid" 2>/dev/null || { echo "SeaweedFS exited before listener readiness." >&2; record_seaweedfs_early_exit listener; return 1; }
  listeners="$(lsof -nP -a -p "$s3_pid" -iTCP -sTCP:LISTEN 2>/dev/null | awk 'NR>1 { print $9 }' || true)"
  if [[ -n "$listeners" ]] && printf '%s\n' "$listeners" | grep -Ev '^127\.0\.0\.1:[0-9]+$' >/dev/null; then
    echo "SeaweedFS has a non-loopback listener." >&2
    return 1
  fi
  ready=true
  for port in "$master_port" "$master_grpc_port" "$volume_port" "$volume_grpc_port" "$filer_port" "$filer_grpc_port" "$s3_port" "$s3_grpc_port"; do
    printf '%s\n' "$listeners" | grep -Fxq "127.0.0.1:$port" || ready=false
  done
  if [[ "$ready" == true ]] && curl -fsS --max-time 2 "http://127.0.0.1:$filer_port/" >/dev/null 2>&1; then
    break
  fi
  if [[ "$attempt" == 45 ]]; then
    echo "SeaweedFS loopback listeners did not become ready." >&2
    return 1
  fi
  sleep 1
done
for attempt in $(seq 1 20); do
  kill -0 "$s3_pid" 2>/dev/null || { echo "SeaweedFS exited before bucket readiness." >&2; record_seaweedfs_early_exit bucket; return 1; }
  printf '%s\n' 's3.bucket.create -name subkit' |
    "$s3" shell -master="127.0.0.1:$master_port.$master_grpc_port" -filer="127.0.0.1:$filer_port.$filer_grpc_port" >/dev/null 2>&1 || true
  if curl -fsS --max-time 2 "http://127.0.0.1:$filer_port/buckets/subkit/" >/dev/null 2>&1; then
    break
  fi
  if [[ "$attempt" == 20 ]]; then
    echo "SeaweedFS bucket did not become ready." >&2
    return 1
  fi
  sleep 1
done

# Validate the exact configured S3 path with one signed put/get/delete roundtrip.
node - "${s3_origin}" "${s3_access}" "${s3_secret}" <<'NODE'
const { createHash, createHmac, randomBytes } = require("crypto");
const [origin, access, secret] = process.argv.slice(2);
const date = new Date();
const stamp = date.toISOString().replace(/[-:]|\.\d{3}/g, "");
const day = stamp.slice(0, 8);
const region = "us-east-1";
const service = "s3";
const hmac = (key, value) => createHmac("sha256", key).update(value).digest();
const hash = (value) => createHash("sha256").update(value).digest("hex");
async function signed(method, path, body = "") {
  const url = new URL(path, origin);
  const payloadHash = hash(body);
  const headers = { host: url.host, "x-amz-content-sha256": payloadHash, "x-amz-date": stamp };
  const canonicalHeaders = Object.entries(headers).map(([k, v]) => `${k}:${v}\n`).join("");
  const signedHeaders = Object.keys(headers).join(";");
  const canonical = [method, url.pathname, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const scope = `${day}/${region}/${service}/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${stamp}\n${scope}\n${hash(canonical)}`;
  const key = hmac(hmac(hmac(hmac(`AWS4${secret}`, day), region), service), "aws4_request");
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${access}/${scope}, SignedHeaders=${signedHeaders}, Signature=${createHmac("sha256", key).update(stringToSign).digest("hex")}`;
  const response = await fetch(url, { method, headers, body: body || undefined, signal: AbortSignal.timeout(10000) }).catch(error => { throw new Error(`S3 ${method}: ${error.message}`); });
  if (!response.ok) throw new Error(`S3 ${method} failed with HTTP ${response.status}`);
  return response;
}
(async () => {
  const key = `qa-roundtrip-${randomBytes(12).toString("hex")}`;
  const body = `qa-${randomBytes(16).toString("hex")}`;
  await signed("PUT", `/subkit/${key}`, body);
  const received = await (await signed("GET", `/subkit/${key}`)).text();
  if (received !== body) throw new Error("S3 roundtrip payload mismatch");
  await signed("DELETE", `/subkit/${key}`);
  process.stdout.write('{"s3_roundtrip":"passed"}\n');
})().catch((error) => { console.error(error.message); process.exit(1); });
NODE

}
