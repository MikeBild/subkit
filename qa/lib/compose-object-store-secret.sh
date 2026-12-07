#!/usr/bin/env bash
# Pass the Compose command (including project/files) after object-store-init completes.
qa_compose_object_store_secret() {
  local secret
  secret=$("$@" exec -T object-store cat /data/.subkit/s3.json 2>/dev/null |
    jq -er '.identities[0].credentials[0].secretKey') || secret=subkit-object-local-only
  printf '%s\n' "$secret"
}
