#!/usr/bin/env bash
# Read after object-store-init; older Compose releases have no persisted identity.
# Pass the complete Compose command (array or function plus project arguments).
qa_compose_object_store_secret() {
  local secret
  secret=$("$@" exec -T object-store cat /data/.subkit/s3.json 2>/dev/null |
    jq -er '.identities[0].credentials[0].secretKey') ||
    secret=subkit-object-local-only
  printf '%s\n' "$secret"
}
