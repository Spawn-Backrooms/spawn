#!/bin/sh
# HUM on a real virtax server, through its command line. Every line is a process of its own, so a
# room has to be found again by its name. Run it where the packed package is installed.
set -eu
hum() { ./node_modules/.bin/hum "$@"; }
export HUM_SWARM="commands-$(date +%s)"
step() { echo; echo "== $*"; }
step doctor;  hum doctor
step run;     hum run coder -- sh -c 'echo made by coder > note.txt; cat /proc/sys/kernel/random/boot_id | tee boot.txt'
step rooms;   hum rooms; hum rooms --json | grep -q coder
step asleep after its command; hum rooms --json | grep -q asleep
step wake;    hum wake coder | tee woke.txt; grep -q 'sameBoot=true' woke.txt
step same boot; hum run coder -- sh -c 'test "$(cat boot.txt)" = "$(cat /proc/sys/kernel/random/boot_id)" && echo same boot'
step sleep;   hum sleep coder
step copy;    hum wake coder; hum copy coder reviewer
step the copy has the file; hum run reviewer -- grep 'made by coder' note.txt
step pass;    hum run reviewer -- sh -c 'echo checked > review.txt'; hum pass reviewer coder review.txt
hum run coder -- grep checked review.txt
step a name with a space and an accent; hum run 'Café room' -- echo hello; hum rooms; hum rm 'Café room' --yes
step meter;   hum meter | tee meter.txt; grep -q '0 awake / 2 total' meter.txt
step rm;      hum rm coder --yes; hum rm reviewer --yes
! hum rooms --json | grep -q 'coder\|reviewer'
echo; echo "all good"
