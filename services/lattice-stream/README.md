# Lattice, live from the cloud

An automated camera tours Lattice on a rented GPU, and a relay sends the picture and the game's own sound to X. No computer of yours has to run.

**Status:** tested with a stand-in game, real Chrome, real FFmpeg, a pretend Vast.ai and a local receiver. The tour's buttons and keys were tried by hand in the live game on 23 December 2026. It has never run on Vast.ai, never drawn Lattice on a rented machine and never reached X. It is not deployed from this repository. Do not create a Modal or Vast.ai account, token or secret from CI.

[RUN.md](RUN.md) has the steps.

## How it works

1. **The control page** (Modal) takes a signed start or stop. A start that says nothing else is a private check: it films, keeps clips and sends nothing.
2. **The relay** (Modal, a small computer with no GPU) runs for the whole stream. It hires a machine, passes its picture on to X without encoding it again, and replaces the machine when it fails.
3. **The machine** (Vast.ai) opens Lattice in Chrome, goes round the rooms, encodes the picture once and sends it to the relay.

No GPU on Modal can draw Lattice today. A check on 23 December 2026 looked at 13 machines with T4, L4, A10, L40S, A100 and RTX PRO 6000 cards in the US, Europe and Asia. All ran driver 620.70.10 with the graphics half left out. Vast.ai's machines use NVIDIA's ordinary container tools, where asking for that half usually gets it. [Some hosts still leave it out](https://github.com/zzuegg/Brainiac/blob/HEAD/cloud/vast/README.md), so every machine is checked first.

### The tour

`game.route` repeats for ever: a district from outside, then three rooms from inside with a slow look around. Every fourth round it flies to the club, walks in and dances near the DJ. It uses the names Spawn gives the game's buttons for screen readers, and the keys a player would press. A new stop comes about every 25 seconds and the club about every 10 minutes.

The club needs a pass. A guest had one without asking on 23 December 2026. If the streamer's account is not let in, the tour goes on without the club.

The page is 96 pixels wider than the picture on each side. Spawn's own buttons and part of the game's fall outside, and nothing on the page is changed. The game's signs and any player's name in the room stay in the picture. The streamer is a visible player.

### When something breaks

| What happens | What viewers see | What it does |
| --- | --- | --- |
| The host has no graphics driver | The card | Deletes the machine and hires another, usually within a minute or two |
| The host dies or its line drops | The card, then earlier moments of this stream | Notices after 45 seconds and hires another. Lattice is back about 4 to 8 minutes later. Not measured on Vast.ai |
| The game freezes, goes black or the tour gets stuck | The still picture for 20 seconds, then the game loading | Opens the game again |
| The line to X drops | X decides. A dropped broadcast cannot be continued there | Connects again after 1 to 15 seconds |
| Six machines in a row show nothing | The card | Stops |

The relay always has something to send, because X ends a broadcast whose source goes quiet.

## Cost

Read on 23 December 2026. Not measured.

| 47.5 hours | |
| --- | --- |
| RTX 3060 on Vast.ai at $0.058 to $0.085 an hour, disk included | $2.76 to $4.04 |
| 105 GB sent at about $13 a TB, 4 GB fetched | $1.45 |
| **Vast.ai in all** | **about $4.20 to $5.50** |
| The relay on Modal, out of its $30 of free use a month | about $2 |

- **The most it can cost:** the relay stops and deletes the machine once its own count reaches $9.50, all checks included. `call budget` changes that. The count takes each host's own prices and assumes that the picture is sent all the time.
- **Which machine:** `vast.pick` takes the lowest total for the time that is left, from verified hosts with 99% reliability or better, 8 processor threads, 50 Mbps up and at most $0.16 an hour. A less reliable host has to be cheaper to win.
- **Three ways to an end:** the relay deletes the machine, a sweep every ten minutes deletes any that is left while no stream is on, and the machine deletes itself five minutes after its end time.

## Limits on X

- A broadcast lasts [24 hours at most](https://help.x.com/en/using-x/live-studio), and one that ended cannot be started again. So a longer stream has two parts, with a source each. They overlap by ten minutes.
- X's own page does not say who may use Live Studio. [Restream](https://restream.io/learn/platforms/how-to-find-x-stream-key/) says that it takes X Premium or Premium+, and that Basic is not enough.

## Secrets

- The rented machine belongs to a stranger who could read anything on it. It gets no account token, no stream key and no Vast.ai key of yours. It holds one key of its own, which works only while it is the machine in use, and it gets one-use login links for Spawn from the relay.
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
- `POST /v1/start` with `{"hours": 1, "send": true}`. Without `send` it is a private check of half an hour.
- `POST /v1/stop`
- `GET /v1/moments/<name>`

## Tests

```sh
cd services/lattice-stream
python -m pip install -r requirements-test.txt
python -m unittest discover -s tests -t .
```

FFmpeg has to be installed. `tests/test_live.py` also needs Chrome, and is skipped unless `SPAWN_LATTICE_STREAM_TEST_CHROME` names it.
