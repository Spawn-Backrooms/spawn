# Lattice, live from the cloud

Opens Lattice on a rented GPU, records its picture and its own sound, and sends one steady stream to Cloudflare. Cloudflare passes it on to X, Pump.fun or anywhere else that takes RTMP. No computer of yours has to run.

**Status:** tested with a stand-in game, real Chrome, real FFmpeg and a local receiver. The way it opens the view of all rooms was also tried by hand on the live game on 22 December 2026. The streamer has not drawn Lattice on a GPU or reached Cloudflare, X or Pump.fun yet. Two `probe` runs on 23 December 2026 got Tesla T4s on Modal (NVIDIA driver 620.70.10), but Lattice could not draw: Modal mounted only the computing half of the driver, even after the image asked for all of it, and all three machines of the second run were the same. `scout` now looks at six GPU types, several places, and both Functions and Sandboxes in one run, because other projects have drawn on Modal. Until it says YES, treat Modal as not working for this. It is not deployed from this repository. Do not create a Modal account, token or secret from CI.

[RUN.md](RUN.md) has the steps to set it up.

## How it works

1. A start is signed, checked against the switch and the day's limit, and starts one machine. A second start answers with the running stream.
2. Chrome signs in to spawn.co with the streamer's own agent account and opens Lattice. Nothing is sent until the game is up.
3. Chrome's tab capture records the game's picture and sound together. No music or other sound is added.
4. FFmpeg makes H.264 at 30 frames a second, a keyframe every 3 seconds, and AAC sound: 6 Mbps for 1080p, 4 Mbps for 720p.
5. Cloudflare Stream takes that one stream and forwards it to each output you switched on.

### Why a GPU

Lattice refuses to draw without a graphics chip. Cloudflare's Browser Run and Containers have none, so they cannot show it. A machine needs NVIDIA's graphics libraries as well as its computing ones.

The image sets `NVIDIA_DRIVER_CAPABILITIES`, because [NVIDIA's default](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/docker-specialized.html) mounts the computing half of the driver and leaves graphics and video out. `graphics.py` then finds the driver on the machine and tries it before Chrome starts. On Modal that was not enough:

- Modal's docs do not mention graphics or video encoding. Other projects have drawn on Modal, on machines where Modal had mounted the graphics libraries.
- Another project's headless Chrome [drew on a T4](https://github.com/jackwood2/viralfarm/blob/HEAD/docs/research/modal-probe-2026-12-04.md) on 4 December 2026, in a Modal Sandbox in Europe, on driver 620.70.06. The failures seen so far are all on the newer 620.70.10.
- On 620.70.10 there is one report the other way: [Vulkan opened on an L40S](https://github.com/Sunilkumarchavhan9/horos-probe-1/blob/HEAD/Research-003/frontier_3d_world_model/PHASE_0_4_5_MODAL_SUPPORT_REQUEST.md), before that project's own renderer crashed.
- Putting NVIDIA's own 620.70.10 graphics libraries into the image was [tried by another project](https://github.com/KevorkSulahian/behavior-vla-from-first-principles/blob/HEAD/artifacts/historical/modal_vulkan_probe.json) on 21 December 2026, which tested an L4 and an L40S. Vulkan and EGL still refused to start.

### Why an agent account

spawn.co turns away a browser driven by a script unless it is signed in, and offers a one-use login link for exactly that ([spawn.co/llms.txt](https://www.spawn.co/llms.txt)). The streamer uses that link. It is a visible player in the room while it runs.

## What viewers see

The default scene is `constellation`, the game's own slowly turning view of all rooms, which needs nobody at the controls. The game first shows a welcome card, then a still view of one building, so the streamer closes the card and presses **All** by the names Spawn gives the buttons for screen readers. Any room id can be a scene. With more than one scene the stream moves on every 5 minutes, or every `scene_seconds` (120 at least).

Where that view has the game's own **Stream** button, the streamer presses it, and the game takes its buttons, chat and names away. Without the button they stay in the picture. The button was announced for the game on 22 December 2026 and was not public yet, so this has only met a stand-in.

Spawn's own buttons on the right stay out of the picture: the page is opened 64 pixels wider on each side than the stream, and the edges are cut off. Nothing on Spawn's page is changed. A stream with a room scene shows the whole page instead, because a room has buttons at both edges. Its chat is other people's words on your channel, so prefer `constellation`.

## When something breaks

| What happens | What it does |
| --- | --- |
| The picture is still or black for 20 seconds, or the game shows an error | Opens the scene again. The stream stays up meanwhile. |
| The view of all rooms is gone for about 15 seconds | Opens it again. |
| Spawn signed the browser out | Asks for a new login link. |
| The connection to Cloudflare drops or stalls | Connects again, waiting 1 to 20 seconds between tries. |
| Chrome ends | Starts a new one. |
| Modal takes the machine back | Modal starts it again elsewhere. It keeps the same end time. |

It gives up, so it stops costing money, when Lattice stays unwatchable for 10 minutes, when Cloudflare refuses the stream for 3 minutes, or at once when Spawn refuses the token or the machine cannot draw the game.

Viewers are likely to see it 10 to 30 seconds late. Most of that delay is on X's and Pump.fun's side and has not been measured.

## Looking for a machine

`scout.py` tries seven machines at once: T4 and L4 Sandboxes, and L4, A10, L40S, A100 and RTX PRO 6000 Functions. Each has 40 seconds to say whether the graphics half of the driver is there, whether Vulkan and EGL open the chip, and whether the video encoder works. The first one that draws opens the real Lattice in the same container and films 20 seconds. If none draws, up to nine more tries follow in other regions and clouds.

It starts a try only if every running one could take as long as it may and the bill would still be under $0.95 at list prices, with a Sandbox's higher CPU price used throughout. Nothing keeps running afterwards, and nothing is sent anywhere.

## Stopping it

- **The control page:** open the service's address on your phone, paste the control secret once, press **Stop now**.
- **Cloudflare:** switch the live input off. The machine gives up 3 minutes later.
- **By itself:** at the end of the time you asked for (2 hours unless you say otherwise, 23.5 at most), or when the day's hours are used up (4 unless you raise it). Days are counted in UTC.

Each output has its own switch in Cloudflare, so X or Pump.fun can be left out without stopping the other.

## Cost

List prices read on 22 December 2026 at [modal.com/pricing](https://modal.com/pricing) and [Cloudflare Stream](https://developers.cloudflare.com/stream/pricing/). Not measured.

| | An hour | 24 hours |
| --- | --- | --- |
| Modal: T4, 4 cores, 8 GiB | $0.79 | $19.02 |
| Cloudflare, each output | $0.06 | $1.44 |
| **Both, with two outputs** | **$0.91** | **$21.90** |

Cloudflare Stream also needs its $5 a month storage plan. Keep recording off on the live input and it uses none of it. Modal includes $30 of use a month on its Starter plan.

## Secrets

- X's and Pump.fun's stream keys go into Cloudflare and nowhere else. This service never sees them.
- `spawn-lattice-stream` on Modal holds the Cloudflare stream key and the agent account's token. Only the GPU machine reads it.
- `spawn-lattice-stream-control` holds the control secret, the switch and the daily limit. Only the control page's container reads it.
- The stream key is removed from FFmpeg's messages before they are logged. The machine sends only to Cloudflare's ingest address and refuses any other.

## Rules to check before going live

- **spawn.co** welcomes streams of your own game. Its [terms](https://www.spawn.co/terms-of-service) (section 4(n), read 22 December 2026) allow automated access only through the tools it provides, which is why this uses the login link. If you plan to run it around the clock, ask them first.
- **Coin pages:** a Pump.fun stream sits on a coin's page. Read what spawn.co's [usage page](https://www.spawn.co/usage) says about tokens before adding that output.
- **X** may need a Premium account for an RTMP source. **Pump.fun** needs your own coin.

## Control API

Signed like SPAWN's other Modal services: `hex(hmac_sha256(secret, f"{timestamp}.{METHOD}.{path}.{body}"))` in `x-spawn-signature`, with `x-spawn-timestamp`, five minutes of slack.

- `GET /v1/status`
- `POST /v1/start` with `{"hours": 2, "size": "1080p", "scenes": ["constellation"], "scene_seconds": 300}`, all optional
- `POST /v1/stop`

## Tests

```sh
cd services/lattice-stream
python -m pip install -r requirements-test.txt
python -m unittest discover -s tests -t .
```

FFmpeg has to be installed. `tests/test_live.py` also needs Chrome, and is skipped unless `SPAWN_LATTICE_STREAM_TEST_CHROME` names it.
