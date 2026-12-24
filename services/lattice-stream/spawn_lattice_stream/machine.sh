#!/usr/bin/env bash
# Turns a bare Ubuntu 24.04 GPU machine into the streamer. Whatever happens, the machine deletes itself at its end time.
set -uo pipefail
log() { echo "$(date -u +%T) $*"; }

# Vast.ai puts a key into each machine that can only manage that machine. Nothing here but this function needs it.
MINE="${CONTAINER_API_KEY:-}" ME="${CONTAINER_ID:-}"
unset CONTAINER_API_KEY
delete_me() {
  log "deleting this machine"
  while true; do
    curl -s -m 30 -o /dev/null -X DELETE -H "Authorization: Bearer $MINE" -H "content-type: application/json" -d '{}' "https://console.vast.ai/api/v0/instances/$ME/"
    sleep 20
  done
}
left=$(( SPAWN_LATTICE_UNTIL - $(date +%s) + 300 ))
( sleep "$(( left > 60 ? left : 60 ))"; delete_me ) &

export DEBIAN_FRONTEND=noninteractive
CHROME_VERSION=161.0.8219.4
CHROME_SHA256=bab3d35844e4db61a3393fef2347fb6c8f41d2e8a5eaafb2aa87e4696684d859

setup() {
  apt-get update -qq && apt-get install -y -qq --no-install-recommends \
    ca-certificates curl unzip ffmpeg python3 python3-venv fonts-liberation fonts-noto-color-emoji \
    libvulkan1 vulkan-tools libglvnd0 libgl1 libglx0 libegl1 \
    libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libcairo2 libcups2t64 libdbus-1-3 libgbm1 \
    libglib2.0-0t64 libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 libxcomposite1 libxdamage1 libxext6 libxfixes3 \
    libxkbcommon0 libxrandr2 libgtk-3-0t64 xvfb xserver-xorg-core mesa-utils-bin elfutils >/dev/null || return 1
  curl -fsSL --retry 3 -o /tmp/chrome.zip "https://storage.googleapis.com/chrome-for-testing-public/${CHROME_VERSION}/linux64/chrome-linux64.zip" || return 1
  echo "${CHROME_SHA256}  /tmp/chrome.zip" | sha256sum --check --quiet || return 1
  unzip -q -o /tmp/chrome.zip -d /opt && rm /tmp/chrome.zip || return 1
  python3 -m venv /opt/streamer && /opt/streamer/bin/pip install -q --disable-pip-version-check websockets==17.4
}

log "setting up"
setup || setup || {
  log "setting up failed"
  curl -fsS -m 20 -o /dev/null -H "Authorization: Bearer $SPAWN_LATTICE_KEY" -H "x-failed: SETUP_FAILED" "$SPAWN_LATTICE_HUB/v1/machine"
  delete_me
}
log "ready"
/opt/streamer/bin/python -u -m spawn_lattice_stream.machine /opt/chrome-linux64/chrome
delete_me
