#!/usr/bin/env bash
set -euo pipefail
python3 qa/release.py download "$1"
