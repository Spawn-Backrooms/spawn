#!/usr/bin/env bash
# Builds the very machine that a rented one becomes, from the same lines of machine.sh, and runs the package in it.
# Only the graphics card is missing, so Chrome uses its own software chip. Run this before any machine is hired: a
# developer's computer has desktop libraries that a rented one lacks. Needs Docker.
#
#   bash tests/image.sh            build it and run everything
#   bash tests/image.sh --keep     use the image from the last time
#
# Behind a proxy, HTTPS_PROXY is passed on, and SPAWN_LATTICE_STREAM_TEST_CA names its certificate file.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)" image=spawn-lattice-stream-machine box="spawn-lattice-build-$$"
base="$(sed -n 's/^IMAGE = "\(.*\)"$/\1/p' "$here/spawn_lattice_stream/vast.py")"

if [[ "${1:-}" != --keep ]]; then
  lines="$(sed -n '/^export DEBIAN_FRONTEND/,/^}/p' "$here/spawn_lattice_stream/machine.sh")"
  ca="${SPAWN_LATTICE_STREAM_TEST_CA:-}"
  docker run --name "$box" --network host ${HTTPS_PROXY:+-e https_proxy="$HTTPS_PROXY"} ${ca:+-v "$ca:/ca.crt:ro" -e CURL_CA_BUNDLE=/ca.crt -e PIP_CERT=/ca.crt} \
    "$base" bash -c "$lines"$'\nsetup'
  docker commit -c 'ENV https_proxy= CURL_CA_BUNDLE= PIP_CERT=' "$box" "$image" >/dev/null
  docker rm "$box" >/dev/null
fi

# No network, so nothing here can reach Spawn, Vast.ai or X.
inside() {
  docker run --rm --network none -v "$here:/srv/code:ro" -w /srv/code -e PYTHONDONTWRITEBYTECODE=1 -e SPAWN_LATTICE_STREAM_IN_IMAGE=1 \
    -e SPAWN_LATTICE_STREAM_TEST_CHROME=/opt/chrome-linux64/chrome "$image" /opt/streamer/bin/python -m unittest "$@"
}
inside tests.test_image
inside tests.test_live.Live.test_a_private_check_that_shows_the_game_passes tests.test_live.Live.test_picture_sound_and_a_lost_connection
echo "The rented machine's setup runs Chrome, records the picture and the sound, and passes a private check."
