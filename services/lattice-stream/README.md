# Lattice, live from the cloud

An automated camera tours Lattice on a rented GPU, and a relay sends the picture and the game's own sound to X. No computer of yours has to run.

**Status:** not working on a rented machine yet. On 23 December 2026 three machines never got past Lattice's loading screen in the picture. A later check, with the fix below, lost three machines before it could say whether the fix works: [what happened](#the-check-that-ended-early). This version is tested with a stand-in game, a stand-in graphics driver that hangs or crashes, real Chrome, real FFmpeg, a pretend Vast.ai and a local receiver. It has not run on a rented machine, and nothing has reached X. It is not deployed from this repository. Do not create a Modal or Vast.ai account, token or secret from CI.

[RUN.md](RUN.md) has the steps.

## How it works

1. **The control page** (Modal) takes a signed start or stop. A start that says nothing else is a private check: it finds a way to draw, films four and a half minutes, keeps clips and sends nothing. A stream to X needs a check that passed in the last 24 hours.
2. **The relay** (Modal, a small computer with no GPU) runs for the whole stream. It hires a machine, passes its picture on to X without encoding it again, and replaces the machine when it fails.
3. **The machine** (Vast.ai) opens Lattice in Chrome, goes round the rooms, encodes the picture once and sends it to the relay.

No GPU on Modal can draw Lattice today. A check on 23 December 2026 looked at 13 machines with T4, L4, A10, L40S, A100 and RTX PRO 6000 cards in the US, Europe and Asia. All ran driver 620.70.10 with the graphics half left out. Vast.ai's machines use NVIDIA's ordinary container tools, where asking for that half usually gets it. [Some hosts still leave it out](https://github.com/zzuegg/Brainiac/blob/HEAD/cloud/vast/README.md), so every machine is checked first.

### The tour

It starts wherever Lattice puts a visitor, room 002 on 23 December 2026, and travels. `game.route` goes through four rooms with a slow look around in each, about 35 seconds a room with the flight, and then to the club. There it walks in, dances near the DJ and looks around. The first visit comes after two rooms. It uses the names Spawn gives the game's buttons for screen readers, and the keys a player would press.

**Half of all the time is spent in the club.** That is one setting, `CLUB_SHARE` in `policy.py`. With half, a round is about three minutes of travel and three minutes in the club. To change it without touching the code:

```bash
.venv/bin/python -m spawn_lattice_stream.call club 60   # percent, then run setup again
```

The club needs a pass. A guest had one without asking on 23 December 2026. If the streamer's account is not let in, the tour goes on without the club.

The page is 96 pixels wider than the picture on each side. Spawn's own buttons and part of the game's fall outside, and nothing on the page is changed. The game's signs and any player's name in the room stay in the picture. The streamer is a visible player.

### Getting the game into the picture

Lattice draws with WebGPU. **Chrome without a screen draws WebGPU on the chip but leaves its canvas out of every picture of the page**, and that is how the first machines ran.

- **Seen here:** the same Chrome with the same settings drew a WebGPU test card both times. Without a screen the recording was black. With a virtual screen it was right. `tests/test_ways.py` repeats this. It uses a software chip.
- **Reported by others:** on an [RTX 4080](https://github.com/OpenAgentsInc/openagents/issues/12678) with nearly the same settings, WebGPU ran on the chip and was missing from the screenshots. [agent-browser](https://agent-browser.dev/webgpu) says that such capture is not supported on Linux without a screen.
- **Not proven:** that a virtual screen is enough with NVIDIA's own driver, and that this is also why Spawn's loading screen never lifted.

So `ways.find` tries up to six ways on the machine itself, with our own test card. As soon as one works, it opens the game, and goes on to the next way only if the game is not in the picture: Chrome on a virtual screen in two variants, on a real X server on the card, by way of OpenGL with and without a screen, and the old way as evidence. For the X server, `screen` takes two files from NVIDIA's own installer of the same version. A way counts only if an NVIDIA chip drew the card and the recording shows it.

### The check that ended early

On the last of three machines, an RTX 3060 with driver 555.58.02, the first two ways ended with `Runtime.evaluate got no answer`. Then the relay gave the machine up as `WENT_SILENT`.

- **The silence was this package's own mistake.** A machine that said nothing for 45 seconds counted as dead, and a machine said nothing while it tried a way. Now it says every ten seconds that it is alive.
- **The missing answer is what a driver that hangs looks like.** With a stand-in for NVIDIA's driver that hangs in `vkCreateDevice`, the same Chrome fails with the same words, at the moment when the recording starts. One that crashes gives other words. `tests/test_ways.py` repeats both.
- **Not known:** where NVIDIA's 555 driver hangs, if it does, and what the first two machines would have shown.

So a check now settles more:

- **Each way has 80 seconds and a Chrome of its own.** What hangs is killed, and the next way starts.
- **The driver is asked without Chrome first** (`probe`): its versions and missing parts, whether each of NVIDIA's two Vulkan libraries opens the chip with and without a screen, whether it really draws, and OpenGL. Parts of the driver that the host left out are added from NVIDIA's own installer of the same version.
- **A program that hangs is asked where.** The report names the call that Chrome's graphics process is stuck in, how Chrome ended, and what it wrote.
- **One report for each machine,** sent again after every step, so a machine that dies still explains itself. `call report` and a button on the control page give all of them as one text.
- **The next machine has another driver.** `vast.pick` takes 580 or newer first, because Chrome drew on 580.173.02 and 595.99.02 here on 23 December, then 570 to 579. Older ones are left out. A version that failed is not hired again in the same check.

### When the picture counts

`game` and `picture` both have to agree before anything is sent:

1. **Spawn's page:** its loading screen, an element named `spawn-curtain`, was there and is gone. A browser that had never seen Lattice needed between 37 and 62 seconds for that on a Mac, so a new machine gets four minutes. Spawn's documents also promise a `spawn-world-shown` mark for some games. Lattice did not have it, so a check that waits for it would never pass.
2. **The recording:** for ten seconds it has detail and it moves. The limits come from screenshots of the loading screen and of the rooms.

A guest card, a loading screen, a black picture and a still one each end a check with a reason of their own. Before the check of 23 December, a picture of a guest card had passed.

### Signing in

Spawn signs a browser in directly only on the network that asked for the link. The relay asks and the machine opens it elsewhere, so [Spawn shows a page that asks first](https://www.spawn.co/llms-full.txt), and `game` presses yes. The machine then hands the sign-in back to the relay, which keeps it in memory and gives it to the next machine. It asks for at most three links in half an hour.

### When something breaks

| What happens | What viewers see | What it does |
| --- | --- | --- |
| The host's graphics driver is missing or cannot draw | The card | Deletes the machine and hires another, usually within a minute or two |
| The host dies or its line drops | The card, then earlier moments of this stream | Notices after 45 seconds and hires another. Lattice is back about 4 to 8 minutes later. Not measured on Vast.ai |
| The game freezes, goes black or the tour gets stuck | The still picture for 20 seconds, then the card and earlier moments | Opens the game again |
| The line to X drops | X decides. A dropped broadcast cannot be continued there | Connects again after 1 to 15 seconds |
| Six machines in a row show nothing | The card | Stops |

X gets nothing before the first real picture of the game. From then on the relay always has something to send, because X ends a broadcast whose source goes quiet.

## Cost

Read on 23 December 2026. Not measured.

| 47.5 hours | |
| --- | --- |
| RTX 3060 on Vast.ai at $0.058 to $0.085 an hour, disk included | $2.76 to $4.04 |
| 105 GB sent at about $13 a TB, 4 GB fetched | $1.45 |
| **Vast.ai in all** | **about $4.20 to $5.50** |
| The relay on Modal, out of its $30 of free use a month | about $2 |

- **A private check:** about 5 to 10 cents when the first machine works, and $0.30 at the most, for three machines at the most. The three machines of the last check cost 7 cents together.
- **The most it can cost:** the relay stops and deletes the machine once its own count reaches $9.50, all checks included. `call budget` changes that. The count takes each host's own prices and assumes that the picture is sent all the time.
- **Which machine:** `vast.pick` takes the lowest total for the time that is left, from verified hosts with a new enough driver, 99% reliability or better, 8 processor threads, 50 Mbps up and at most $0.16 an hour. A less reliable host has to be cheaper to win.
- **Three ways to an end:** the relay deletes the machine, a sweep every ten minutes deletes any that is left while no stream is on, and the machine deletes itself five minutes after its end time.

## Limits on X

- A broadcast lasts [24 hours at most](https://help.x.com/en/using-x/live-studio), and one that ended cannot be started again. So a longer stream has two parts, with a source each. They overlap by ten minutes.
- X's own page does not say who may use Live Studio. [Restream](https://restream.io/learn/platforms/how-to-find-x-stream-key/) says that it takes X Premium or Premium+, and that Basic is not enough.

## Secrets

- The rented machine belongs to a stranger who could read anything on it. It gets no account token, no stream key and no Vast.ai key of yours. It holds one key of its own, which works only while it is the machine in use, and it gets a one-use login link or the running sign-in for Spawn from the relay.
- What a dishonest host could do: use the streamer's open Spawn session, or change the picture. Use a Spawn account made only for this, and press **Stop now** if the picture is wrong.
- `spawn-lattice-stream` on Modal holds the Vast.ai key, X's keys and the streamer's Spawn token. `spawn-lattice-stream-control` holds the control secret and the limits.
- Stream keys are removed from FFmpeg's messages before they are logged.

## Rules to check before going live

- **spawn.co** welcomes streams of your own game. Its [terms](https://www.spawn.co/terms-of-service) (section 4(n), read 22 December 2026) allow automated access only through the tools it provides, which is why this uses its login link. Ask them before you run it around the clock.
- **Coin pages:** a Pump.fun stream sits on a coin's page. Read what spawn.co's [usage page](https://www.spawn.co/usage) says about tokens first. Pump.fun is not connected here.
- **The title** should say that an automated camera is touring.

## Control API

Signed like SPAWN's other Modal services: `hex(hmac_sha256(secret, f"{timestamp}.{METHOD}.{path}.{body}"))` in `x-spawn-signature`, with `x-spawn-timestamp`, five minutes of slack.

- `GET /v1/status`
- `POST /v1/start` with `{"hours": 1, "send": true}`. Without `send` it is a private check.
- `POST /v1/stop`
- `GET /v1/moments/<name>`, clips, and `checks/<name>` for a check's pictures and reports

## Tests

```sh
cd services/lattice-stream
python -m pip install -r requirements-test.txt
python -m unittest discover -s tests -t .
```

FFmpeg has to be installed. `tests/test_live.py` and `tests/test_ways.py` also need Chrome and Xvfb, and are skipped unless `SPAWN_LATTICE_STREAM_TEST_CHROME` names it.
