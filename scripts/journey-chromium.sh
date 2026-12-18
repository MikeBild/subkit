#!/usr/bin/env bash
set -euo pipefail

# The hosted Noble runner also has unrelated vendor repositories. Limit only
# these apt calls to the signed Ubuntu sources and retain all other indexes.
ubuntu=(-o Dir::Etc::sourcelist=/etc/apt/sources.list.d/ubuntu.sources
        -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=false
        -o APT::Update::Error-Mode=any)
sudo apt-get "${ubuntu[@]}" update
# Playwright's ubuntu24.04-x64 tools and chromium dependencies. Check them
# against each suite's pinned CLI so dependency drift fails before the tests.
sudo apt-get "${ubuntu[@]}" install -y --no-install-recommends \
  xvfb fonts-noto-color-emoji fonts-unifont libfontconfig1 libfreetype6 \
  xfonts-cyrillic xfonts-scalable fonts-liberation fonts-ipafont-gothic \
  fonts-wqy-zenhei fonts-tlwg-loma-otf fonts-freefont-ttf \
  libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 \
  libcairo2 libcups2t64 libdbus-1-3 libdrm2 libgbm1 libglib2.0-0t64 \
  libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 libxcomposite1 \
  libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2
"$1" install-deps --dry-run chromium
"$1" install chromium
