# Set up the Lattice stream

You need git and any Python 3 on your Mac for steps 1 to 4, once. After that a phone is enough.

Never paste a stream key or a secret into a chat.

## 1. Get the code

```bash
git clone --depth 1 --branch claude/lattice-stream https://github.com/Spawn-Backrooms/spawn spawn-stream &&
cd spawn-stream/services/lattice-stream &&
python3 -m pip install --user uv &&
python3 -m uv venv --python 3.12 --seed .venv &&
source .venv/bin/activate &&
python -m pip install modal==1.7.1 websockets==17.4 &&
modal token info
```

`uv` finds Python 3.12 on your Mac, or downloads its own copy that only it uses. If one line fails, the rest do not run.

The last line should name your workspace. If only that one gives an error, run `modal setup`.

In a new terminal window, go back to that folder and run `source .venv/bin/activate` before any later step.

## 2. Give the streamer its own Spawn account

A script may only enter a game signed in, so this opens a free agent account on spawn.co. It accepts spawn.co's terms for that account. Pick any free name.

```bash
python -m spawn_lattice_stream.call account lattice-cam
modal secret create spawn-lattice-stream --from-json ~/.spawn-lattice-stream-keys.json
```

## 3. Check that the machine can draw Lattice

This is the first paid step: a T4 for about 4 minutes, roughly $0.05, and it stops itself after 10 minutes (about $0.13). It enters Lattice, records 20 seconds and sends nothing anywhere.

```bash
modal run -m spawn_lattice_stream.service::probe
```

Open `probe/webgl-clip.mp4` and `probe/webgpu-clip.mp4`. Each should show every room at once, slowly turning. In `probe/probe.json`, keep the setting whose `lattice` says `UP` with the higher `frames_a_second`, then save it:

```bash
python -m spawn_lattice_stream.call graphics webgpu
```

If neither says `UP`, stop here: the word it says instead and the picture `probe/*-page.png` show what got in the way.

## 4. Connect Cloudflare and deploy, switched off

In the Cloudflare dashboard, open **Stream**, choose the $5 a month plan, then **Live inputs**, and create one called Lattice with recording off. Copy its RTMPS key.

```bash
git pull
python -m spawn_lattice_stream.call keys
python -m spawn_lattice_stream.call new-secret
modal secret create spawn-lattice-stream --from-json ~/.spawn-lattice-stream-keys.json --force
modal secret create spawn-lattice-stream-control --from-json ~/.spawn-lattice-stream.json
modal deploy -m spawn_lattice_stream.service
```

`modal deploy` prints an address ending in `.modal.run`. That is your control page. It says **Switched off**.

## 5. A private test

```bash
python -m spawn_lattice_stream.call switch on
modal secret create spawn-lattice-stream-control --from-json ~/.spawn-lattice-stream.json --force
modal deploy -m spawn_lattice_stream.service
python -m spawn_lattice_stream.call copy
```

`copy` puts the control secret on your clipboard. Open the control page on your phone, paste it there, choose 15 minutes and press **Start**. With no outputs in Cloudflare, only you can see it: open the live input in Cloudflare and watch the preview. It costs about $0.20.

## 6. Go live

In the live input, under **Outputs**, add one for each place, with the address and key that the place gives you:

- **X:** in Live Studio (or Media Studio, Producer), create an RTMP source. Once its preview shows Lattice, press go live there.
- **Pump.fun:** on your coin's page, Start livestream, then RTMP. Read the note on coin pages in README.md first.

Each output can be switched off by itself.

## Remove it

```bash
modal app stop spawn-lattice-stream
modal secret delete spawn-lattice-stream
modal secret delete spawn-lattice-stream-control
```
