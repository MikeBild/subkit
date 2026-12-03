#!/usr/bin/env bash
# Source this file to get the pinned release under test (qa/coverage/release-pin.json):
#   QA_PIN_TAG QA_PIN_VERSION QA_PIN_COMMIT QA_PIN_RELEASE_ID QA_PIN_PUBLISHED_AT
#   QA_PIN_RELEASE_JSON QA_PIN_ENGINE_IMAGE QA_PIN_DESKTOP QA_PIN_PREVIOUS_TAG
_qa_pin_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
eval "$(python3 "$_qa_pin_root/qa/coverage/release_pin.py" env)"
unset _qa_pin_root
