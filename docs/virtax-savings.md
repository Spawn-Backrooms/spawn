# What the meter in the film shows, and how to redo it

One job (the checkpoint lantern) goes through four of SPAWN's nineteen specialist Backrooms. Two ways to keep the same nineteen computers on the same kind of server, over the same time:

- **With virtax:** a room's computer is awake only while its room works. The others are asleep: their memory is on disk. One server.
- **Always on:** all nineteen stay awake, because a room without sleep and wake has to be ready when a job comes.

This compares virtax with leaving the computers on. It doesn't compare virtax with another product.

**What ran where:** the four tasks were recorded on our own cloud computer, not on virtax, and their real durations drive the meter. Wake, sleep, the copy of the running computer and the job's code tests ran on real virtax 0.1.28 on Jan 2, 2027: one node on a GitHub runner with 4 CPUs and 16 GB, nineteen computers with these room names, 512 MB each. The table below uses our rooms' own sizes instead, so it is an estimate. Energy and cost are estimates, made with the sums below.

## Inputs

| Input | Value | Source |
| --- | --- | --- |
| The nineteen rooms | 40 vCPU, 92 GB memory, 184 GB working disk | Sum of each room's minimum in SPAWN's own room list |
| Rooms in the job | MOTH-07 4 GB, VESPER-04 8 GB, COINOP-40 4 GB, LATCH-03 4 GB, 2 vCPU each | The same list |
| A server | 4 vCPU, 16 GB | boxd's published machine size |
| Wake | 112 ms, same memory, process and boot id (COINOP-40; median of 10 wakes: 107 ms) | [The run that the film shows](https://github.com/Spawn-Backrooms/spawn/actions/runs/53349254932) |
| Sleep | 230 ms, then no CPU in use (COINOP-40 after its job; median of 10: 185 ms; the very first sleep of a new computer: 1.86 s) | The same run |
| Prices | €0.039 an active vCPU hour, €0.012 a GB of memory an hour, €0.00008 a GB of disk an hour, without VAT | [boxd's price page](https://boxd.sh/pricing), read Jan 2, 2027 |
| Power of a vCPU | 0.74 W idle, 3.5 W at full load (AWS averages) | [Cloud Carbon Footprint, methodology](https://www.cloudcarbonfootprint.org/docs/methodology/) |
| Power of memory | 0.392 W a GB | The same |
| Power of SSD storage | 1.2 W a TB | The same |
| Data centre overhead (PUE) | 1.135 | The same |

## The job's real steps

| Step | Real time, with wake and sleep | Awake with virtax | Memory awake | vCPU at work |
| --- | --- | --- | --- | --- |
| MOTH-07 | 142.3 s | MOTH-07 | 4 GB | 2 |
| VESPER-04 | 80.3 s | VESPER-04 | 8 GB | 2 |
| COINOP-40 | 86.1 s | COINOP-40 | 4 GB | 2 |
| LATCH-03 (COINOP-40 stays awake) | 17.3 s | COINOP-40, LATCH-03 | 8 GB | 2 |

Hand-overs between the rooms aren't counted on either side.

## Results

| Metric | With virtax | Always on | Factor | Formula |
| --- | --- | --- | --- | --- |
| Computers awake, at most | 2 | 19 | 9.5x | count |
| Memory awake, at most | 8 GB | 92 GB | 11.5x | sum of the awake rooms |
| vCPU awake, at most | 4 | 40 | 10.0x | sum of the awake rooms |
| Servers of 16 GB | 1 | at least 6 | 6.0x | 92 / 16, rounded up, without the server's own needs |
| Memory held over the job | 28.3 GB-minutes | 500.1 GB-minutes | 17.7x | memory awake x minutes |
| Energy, estimate | 1.55 Wh | 6.29 Wh | 4.1x | (servers x (4 x 0.74 W + 16 x 0.392 W) + vCPU at work x 2.76 W + disk x 0.0012 W) x 1.135 x hours |
| Cost, estimate | €0.0264 | €0.1128 | 4.3x | (servers x 16 x €0.012 + vCPU at work x €0.039 + disk x €0.00008) x hours |
| Power while one room works | 17 W | 69 W | 4.1x | as energy, without hours |
| Price of an hour like this | €0.29 | €1.24 | 4.3x | as cost, without hours |
| A month like this, estimate | €213 | €909 | 4.3x | the hour above x 730, with one 4 GB room at work all the time |

Total real time of the job: 326 s.

## What makes it fair

- The virtax side pays for its whole server all the time, also for the part of it that nobody uses.
- The work itself (vCPU at work) counts the same on both sides, at full load.
- Both sides pay for the nineteen working disks. The virtax side also pays for the disk space of the sleeping computers' memory (92 GB less what is awake).
- Real machines often use less memory than their minimum size. That makes both sides cheaper, and the number of servers is the part to check first.
