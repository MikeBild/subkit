#!/usr/bin/env bash
# Prints the image ID the running engine container must have for the subject under test.
# A signed release names it (engine_config_digest); a main subject is the image built locally
# from the checkout, so its ID comes from that image.
set -euo pipefail
: "${QA_RELEASE:?runner must supply resolved release metadata}"
if [[ $(jq -r '.subject // "release"' <<< "$QA_RELEASE") == main ]]; then
  image=$(jq -er .engine_image <<< "$QA_RELEASE") || { echo "The main subject names no engine_image" >&2; exit 1; }
  docker image inspect --format '{{.Id}}' "$image"
else
  jq -er '.engine_config_digest | select(type == "string" and length > 0)' <<< "$QA_RELEASE" ||
    { echo "The release subject has no engine_config_digest" >&2; exit 1; }
fi
