# Examples

| Example | What it needs |
| --- | --- |
| [`virtax-recovery.mjs`](virtax-recovery.mjs): a lost answer, sleep, a repeated command, an older writer | Nothing but Node. It uses virtax's test control plane |
| [`virtax-live.mjs`](virtax-live.mjs): the provider suite and measurements on real machines | A virtax server, with `VIRTAX_API` and `VIRTAX_API_KEY` set |
| [`virtax_inventory.py`](virtax_inventory.py), [`virtax_readback.py`](virtax_readback.py): look at machines and files that exist already | `vx` and read access to a cluster |

The steps to install are in [the entry](../../../README.md#run-it).

## Check the CLI integration locally

Run these in `services/computer-host`. The Python 3.9+ tests run offline with no dependencies. The last command also needs Node, the packages installed above and the official [vx 0.1.28](https://github.com/boxd-sh/virtax/releases/tag/v0.1.28) executable on your path. It connects the real CLI to simulated guests on loopback port 7400. A matching pair must pass and a one-byte change must fail. It stops if the port is busy.

```sh
python3 -B examples/test_virtax_inventory.py
python3 -B examples/test_virtax_readback.py
node examples/virtax-readback-wire.mjs
```

## Verify a file on an existing Virtax guest

These Python commands use the configured `vx` directly, independently of the Node demo. Use a trusted CLI and an authorized cluster. The [0.1.28 release manifest](https://storage.googleapis.com/virtax-releases/releases/0.1.28/manifest.json) names two different identifiers. The CLI release is `0.1.28` and the cluster build is `c4473dc9b62ba4b2`. The file check verifies both and refuses mixed builds.

From the same directory, supply the exact project label, running machine ID, canonical absolute path of a non-sensitive sample file and its SHA-256 from an independent receipt. Keep these inputs private. The file must be 1 byte to 1 MiB. Only an existing guest with read access is needed.

```sh
python3 -B examples/virtax_readback.py --project "$PROJECT" --machine "$MACHINE" \
  --file "$GUEST_FILE" --sha256 "$EXPECTED_SHA256"
```

Add `--peer "$PEER"` to check a second guest on the same project, and `--peer-file "$PEER_FILE"` if its path differs. Success returns the time, release, build, guest count, byte count, digest and `match: true`. The check observes matching bytes on distinct machines and boot disks. It does not transfer files, start guests, establish which disk backs the path or prove who performed a handoff. Exit 1 means a check failed. Exit 2 means invalid arguments or unavailable data.

For a single guest, add `--watch-resume 120` to verify the file before and after an operator-controlled hibernation. Once the first read passes, the command waits for a stable hibernated state and then a stable running state. Keep the guest asleep until the second prompt appears. Both transitions must be observed within the window (1–600 seconds). Neither the verifier nor its tests change guest power. A passing report includes both timestamps, the observed phases and `sameBootDisk`. This checks the boot disk identity and file bytes. It cannot attest to in-memory process continuity.

For a separate fleet count, use `python3 -B examples/virtax_inventory.py --project "$PROJECT"` with full read access to the cluster inventory. Machines and disks must share the project label. The command checks for a single ready boot disk per machine, unique across visible attachments. It reports aggregate counts only. Exit 1 means an empty or incomplete match, and exit 2 means the inventory changed or could not be read reliably. Both Python tools accept `--cli` for a custom executable.
