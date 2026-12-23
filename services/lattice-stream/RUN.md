# Put Lattice live on X for up to two days

You need git and any Python 3 on your Mac for step 3. After that the control page is enough, on your phone too.

Never paste a key into a chat. Everything here asks for keys in your own Terminal and sends them only to your own Modal account.

## 1. Vast.ai: an account, $10 and a key

1. Open an account on [vast.ai](https://vast.ai) and confirm the email address.
2. In **Billing**, add $10 once. Leave auto-billing off.
3. In **Keys**, create an API key. It needs to read and write instances, and to search offers.

Vast.ai asks for a card. It can charge that card if the balance ever goes below zero, so the streamer stops at $9.50 and deletes its machine.

## 2. X: two sources

X ends every broadcast after 24 hours. For two days you need two broadcasts, and each needs its own source.

1. Open [Live Studio](https://x.com/i/live-studio) and create two sources in the same US East region. Going live from other software needs X Premium.
2. Keep the page open. Step 3 asks for the RTMPS address and for the two stream keys.

## 3. One command

In the folder you cloned before, `spawn-stream/services/lattice-stream`:

```bash
git pull && .venv/bin/python -m spawn_lattice_stream.call setup
```

It asks for four things, one at a time: the Vast.ai key, X's RTMPS address, and the two stream keys. Then it sends them to your Modal account, deploys the service, opens the control page and copies its secret. Paste the secret there once. Nothing is running yet and nothing has been spent.

Press Enter to skip the X questions for now. A private check needs only the Vast.ai key. Run the same command again to add or change a key.

If you never cloned it, or the streamer has no Spawn account yet:

```bash
git clone --depth 1 --branch claude/lattice-stream https://github.com/Spawn-Backrooms/spawn spawn-stream &&
cd spawn-stream/services/lattice-stream &&
python3 -m pip install --user uv &&
python3 -m uv venv --python 3.12 --seed .venv &&
.venv/bin/python -m pip install modal==1.7.1 websockets==17.4 &&
.venv/bin/modal token info &&
.venv/bin/python -m spawn_lattice_stream.call account lattice_cam
```

## 4. A private check

On the control page, press **Film a private check**. It hires a machine, films Lattice for up to half an hour and sends nothing anywhere. It costs about 5 to 20 cents.

The page says where the camera is. Clips of each stop appear below. Look for three things:

- the picture moves smoothly
- the rooms and the club both show up
- the sound is the game's own

Press **Stop now** when you have seen enough.

## 5. Go live

1. In Live Studio, make the first broadcast on source 1. Say in the title that an automated camera is touring.
2. On the control page, choose how long and press **Send it to X**. X's preview shows a card within a minute, and Lattice about five minutes later.
3. In Live Studio, press go live.
4. For two days, also make the second broadcast on source 2. Schedule it for 23 hours and 45 minutes after you pressed **Send it to X**, with auto-start on.

The second broadcast starts about five minutes before the first one ends. Viewers have to move over to it, so post its link.

## 6. Afterwards

It ends by itself at the time shown, or when you press **Stop now**, and deletes the rented machine. The clips stay on the control page.

To be sure, look at **Instances** on vast.ai: it should be empty. In Live Studio, delete the two sources, so their keys no longer work.

## Remove it

```bash
.venv/bin/modal app stop spawn-lattice-stream
.venv/bin/modal secret delete spawn-lattice-stream
.venv/bin/modal secret delete spawn-lattice-stream-control
.venv/bin/modal volume delete spawn-lattice-moments
```
