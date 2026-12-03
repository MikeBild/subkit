#!/usr/bin/env bash
# Source in the disposable fixture. Its caller owns the scratch directory and PID.
rustfs_sha256() { openssl dgst -sha256 -r "$1" | awk '{print $1}'; }

prepare_rustfs() {
  local archive_dir=$1 asset digest origin
  case "$(uname -s):$(uname -m)" in
    Linux:x86_64)
      asset=rustfs-linux-x86_64-gnu-v1.0.6.zip
      digest=4f0bf3fecbe861467427ff506aee22c302cfd5ac8b7dcbde71714f8e5e680dea
      ;;
    Darwin:arm64)
      asset=rustfs-macos-aarch64-v1.0.6.zip
      digest=e0bf7e8aeee45490034576fde6513377db81844d8c40e24c57269e9bb274882f
      ;;
    *) echo "No pinned RustFS archive for this platform." >&2; return 1 ;;
  esac
  origin="https://github.com/rustfs/rustfs/releases/download/1.0.6/$asset"
  mkdir -p "$archive_dir"
  if [[ -n "${QA_RUSTFS_CACHE:-}" ]]; then
    cp "$QA_RUSTFS_CACHE/$asset" "$archive_dir/$asset"
  else
    curl -fsSL --retry 2 "$origin" -o "$archive_dir/$asset"
  fi
  [[ "$(rustfs_sha256 "$archive_dir/$asset")" == "$digest" ]] || return 1
  unzip -p "$archive_dir/$asset" rustfs > "$archive_dir/rustfs"
  chmod 700 "$archive_dir/rustfs"
  RUSTFS_BIN="$archive_dir/rustfs"
  jq -n --arg url "$origin" --arg archive_sha256 "$digest" \
    --arg binary_sha256 "$(rustfs_sha256 "$RUSTFS_BIN")" --arg version "$("$RUSTFS_BIN" --version)" \
    '{url:$url,archive_sha256:$archive_sha256,binary_sha256:$binary_sha256,version:$version}' > "$archive_dir/provenance.json"
}

start_rustfs() {
  local scratch=$1
  [[ "$QA_OIDC_S3_PORT" =~ ^[1-9][0-9]{3,4}$ ]] && (( QA_OIDC_S3_PORT >= 1024 && QA_OIDC_S3_PORT <= 65535 )) || return 1
  mkdir -p "$scratch/home" "$scratch/data"
  env -i PATH="$PATH" HOME="$scratch/home" \
    RUSTFS_ACCESS_KEY="$QA_OIDC_S3_ACCESS" RUSTFS_SECRET_KEY="$QA_OIDC_S3_SECRET" \
    RUSTFS_CONSOLE_ENABLE=false RUSTFS_ADDRESS="127.0.0.1:$QA_OIDC_S3_PORT" \
    RUSTFS_REGION=us-east-1 "$RUSTFS_BIN" server "$scratch/data" > "$scratch/rustfs.log" 2>&1 &
  RUSTFS_PID=$!
  for _ in $(seq 1 35); do
    kill -0 "$RUSTFS_PID" 2>/dev/null || return 1
    if [[ "$(s3_request GET / "$scratch/ready" 2>/dev/null)" == 200 ]]; then return 0; fi
    sleep 1
  done
  return 1
}
