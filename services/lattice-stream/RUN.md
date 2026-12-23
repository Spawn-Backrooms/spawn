# Set up the Lattice stream

You need git and any Python 3 on your Mac for steps 1 to 4, once. After that a phone is enough.

Never paste a stream key or a secret into a chat.

## 1. Get the code

```bash
git clone --depth 1 --branch claude/lattice-stream https://github.com/Spawn-Backrooms/spawn spawn-stream &&
cd spawn-stream/services/lattice-stream &&
python3 -m pip install --user uv &&
python3 -m uv venv --python 3.12 --seed .venv &&
.venv/bin/python -m pip install modal==1.7.1 websockets==17.4 &&
.venv/bin/modal token info
```

`uv` finds Python 3.12 on your Mac, or downloads its own copy that only it uses. If one line fails, the rest do not run.

The last line should name your workspace. If only that one gives an error, run `.venv/bin/modal setup`.

The later steps run in this same folder. They name `.venv/bin/` in full, so they work in any terminal window without activating anything.

## 2. Give the streamer its own Spawn account

A script may only enter a game signed in, so this opens a free agent account on spawn.co. It accepts spawn.co's terms for that account. Pick any free name made of letters, numbers and underscores.

```bash
.venv/bin/python -m spawn_lattice_stream.call account lattice_cam &&
.venv/bin/modal secret create spawn-lattice-stream --from-json ~/.spawn-lattice-stream-keys.json &&
.venv/bin/python -m spawn_lattice_stream.call new-secret &&
.venv/bin/modal secret create spawn-lattice-stream-control --from-json ~/.spawn-lattice-stream.json
```

The last two lines make the secret for the control page, switched off. Modal looks for both secrets before it runs anything, so step 3 needs them too.

## 3. Find a Modal machine that can draw Lattice

This is the first paid step. It usually costs 10 to 30 cents and can never pass $0.95.

```bash
git pull && .venv/bin/modal run --quiet --detach -m spawn_lattice_stream.scout
```

It takes about 5 minutes and prints one short table. The last lines say **YES**, **HALF** or **NO**:

- **YES:** Lattice drew. The clip is in `scout/lattice.mp4`.
- **HALF:** a graphics chip opened, but Lattice did not. The line says why.
- **NO:** no machine opened a graphics chip. Stop here.

If your internet drops, the check carries on without you. Wait 10 minutes, then print its answer for free with the same command and `--last` at the end.

Then go to step 4 only after a **YES**, and only once `policy.py` names the GPU type that worked. It names a T4 now, and T4s have failed so far.

## 4. Connect Cloudflare and deploy, switched off

In the Cloudflare dashboard, open **Stream**, choose the $5 a month plan, then **Live inputs**, and create one called Lattice with recording off. Copy its RTMPS key.

```bash
git pull &&
.venv/bin/python -m spawn_lattice_stream.call keys &&
.venv/bin/modal secret create spawn-lattice-stream --from-json ~/.spawn-lattice-stream-keys.json --force &&
.venv/bin/modal deploy -m spawn_lattice_stream.service
```

The last line prints an address ending in `.modal.run`. That is your control page. It says **Switched off**.

## 5. A private test

```bash
.venv/bin/python -m spawn_lattice_stream.call switch on &&
.venv/bin/modal secret create spawn-lattice-stream-control --from-json ~/.spawn-lattice-stream.json --force &&
.venv/bin/modal deploy -m spawn_lattice_stream.service &&
.venv/bin/python -m spawn_lattice_stream.call copy
```

`copy` puts the control secret on your clipboard. Open the control page on your phone, paste it there, choose 15 minutes and press **Start**. With no outputs in Cloudflare, only you can see it: open the live input in Cloudflare and watch the preview. It costs about $0.20.

## 6. Go live

In the live input, under **Outputs**, add one for each place, with the address and key that the place gives you:

- **X:** in Live Studio (or Media Studio, Producer), create an RTMP source. Once its preview shows Lattice, press go live there.
- **Pump.fun:** on your coin's page, Start livestream, then RTMP. Read the note on coin pages in README.md first.

Each output can be switched off by itself.

## Remove it

```bash
.venv/bin/modal app stop spawn-lattice-stream
.venv/bin/modal secret delete spawn-lattice-stream
.venv/bin/modal secret delete spawn-lattice-stream-control
```
