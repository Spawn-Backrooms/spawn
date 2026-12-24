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
git stash push -m "my edits" && git branch "my-edits-$(date +%m%d-%H%M)" && git fetch origin claude/lattice-stream && git reset --keep FETCH_HEAD && .venv/bin/python -m spawn_lattice_stream.call setup
```

The first half puts any edits of yours aside before it updates. `git stash list` shows them, and `git stash show -p` prints the newest. Edits that you committed are in the `my-edits-…` branch.

Then it asks for four things, one at a time: the Vast.ai key, X's RTMPS address, and the two stream keys. It sends them to your Modal account, deploys the service, opens the control page and copies its secret. Paste the secret there once. Nothing is running yet and nothing has been spent.

Press Enter to keep a key that is already saved, or to skip the X questions for now. A private check needs only the Vast.ai key. Run the same command again to add or change a key.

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

One command updates to the newest version, films a private check, follows it and prints its full report:

```bash
git stash push -m "my edits" && git fetch origin claude/lattice-stream && git reset --keep FETCH_HEAD && .venv/bin/python -m spawn_lattice_stream.call update && .venv/bin/python -m spawn_lattice_stream.call check
```

`update` uses the keys that are saved and asks nothing. The button **Film a private check** on the control page does the same as `check`. It sends nothing anywhere.

- **Cost:** about 5 to 10 cents when the first machine works. It stops by itself, at the latest at $0.30.
- **Time:** about 15 to 25 minutes when the first machine works, and an hour at the most.

It asks the graphics driver first, then tries up to five ways to draw, signs in, and films Lattice for four and a half minutes with the first way that really shows the game. That is two rooms and then the club. If a machine cannot draw, it goes on to another one with a different driver, up to three.

**The check passed** means that Spawn's loading screen went away and that a detailed, moving picture was recorded. Still, watch the clips. Look for three things:

- the picture moves smoothly
- the rooms and the club both show up, not a card or a message. The page lists where the camera has been
- the sound is the game's own

If it did not pass, send the whole report along. It is printed at the end, copied to your clipboard on a Mac, and saved as `spawn-lattice-report.txt` in your home folder. **Copy the full report** on the control page and `call report` give it again. Another check right away costs money and is unlikely to change the answer.

## 5. Go live

**Send it to X** works only when a check has passed in the last 24 hours.

1. In Live Studio, make the first broadcast on source 1. Say in the title that an automated camera is touring.
2. On the control page, choose how long and press **Send it to X**. X gets nothing until the real game is in the picture. That takes about 8 to 12 minutes.
3. When X's preview shows Lattice, press go live in Live Studio.
4. For two days, also make the second broadcast on source 2. Schedule it for 23 hours and 45 minutes after you pressed **Send it to X**, with auto-start on.

The second broadcast starts about five minutes before the first one ends. Viewers have to move over to it, so post its link.

The camera travels from room to room and spends half its time in the club. To change that, run `.venv/bin/python -m spawn_lattice_stream.call club 60` for 60%, then setup again.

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
