#!/usr/bin/env bash
# Use the native toolchain when available. The Linux factory image has Node but no Swift.
set -eu
if command -v swift >/dev/null; then
  if [[ "$1" == --install ]]; then exit 0; fi
  exec swift "$1"
fi

# Keep the disposable compiler cache off the factory's space-limited checkout volume.
npm_exec=(npm exec --yes --ignore-scripts --cache="/var/tmp/subkit-swift-npm-$(id -u)"
  --package=@swiftbrowser/wasm-compiler@0.30.3 --package=@swiftbrowser/wasm-sdk@0.30.3)
if [[ "$1" == --install ]]; then
  exec "${npm_exec[@]}" --prefer-offline -- true
fi
exec "${npm_exec[@]}" --offline -- sh -ec '
  sdk="$(dirname "$(command -v swiftbrowser-wasmc)")/../@swiftbrowser/wasm-sdk/wasm32-unknown-wasip1"
  exec swiftbrowser-wasmc --sdk "$sdk" --run --output "${1%.swift}.wasm" "$1"
' sh "$1"
