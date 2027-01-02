import type { Meter, RoomState } from "./types.ts";

const GIB = 1024 ** 3;
const MINUTE_MS = 60_000;

interface TrackedRoom {
  state: RoomState;
  memoryBytes: number;
}

/** Tracks observed room awake/asleep/off state transitions over time.
 * Reports memory and GiB-minutes against all rooms staying always on.
 * Contains no money or energy math. */
export class SwarmMeter {
  private readonly now: () => number;
  private readonly rooms = new Map<string, TrackedRoom>();
  private lastAt: number;
  private gbMsAwake = 0;
  private gbMsAlwaysOn = 0;
  private wakes = 0;
  private sleeps = 0;

  constructor(now: () => number = Date.now) {
    this.now = now;
    this.lastAt = this.now();
  }

  private flush(): void {
    const current = this.now();
    const dt = Math.max(0, current - this.lastAt);
    if (dt > 0 && this.rooms.size > 0) {
      let awakeBytes = 0;
      let totalBytes = 0;
      for (const room of this.rooms.values()) {
        totalBytes += room.memoryBytes;
        if (room.state === "awake") awakeBytes += room.memoryBytes;
      }
      this.gbMsAwake += (awakeBytes / GIB) * dt;
      this.gbMsAlwaysOn += (totalBytes / GIB) * dt;
    }
    this.lastAt = current;
  }

  /** Records the initial or observed state of a room without counting a transition. */
  observe(name: string, state: RoomState, memoryBytes: number): void {
    this.flush();
    this.rooms.set(name, { state, memoryBytes });
  }

  /** Records a state change for a room and increments wakes/sleeps counters when transitioning. */
  transition(name: string, nextState: RoomState, memoryBytes: number): void {
    this.flush();
    const prev = this.rooms.get(name);
    if (prev) {
      if (prev.state !== "awake" && nextState === "awake") this.wakes += 1;
      if (prev.state === "awake" && nextState === "asleep") this.sleeps += 1;
    }
    this.rooms.set(name, { state: nextState, memoryBytes });
  }

  /** Stops tracking a removed room after flushing elapsed usage. */
  remove(name: string): void {
    this.flush();
    this.rooms.delete(name);
  }

  /** Total awake memory currently observed across rooms, in bytes. */
  awakeMemoryBytes(excludeName?: string): number {
    let total = 0;
    for (const [name, room] of this.rooms) {
      if (name !== excludeName && room.state === "awake") total += room.memoryBytes;
    }
    return total;
  }

  snapshot(): Meter {
    this.flush();
    let awake = 0;
    let memoryAwake = 0;
    let memoryAlwaysOn = 0;
    for (const room of this.rooms.values()) {
      memoryAlwaysOn += room.memoryBytes;
      if (room.state === "awake") {
        awake += 1;
        memoryAwake += room.memoryBytes;
      }
    }
    return {
      rooms: this.rooms.size,
      awake,
      memoryAwake,
      memoryAlwaysOn,
      gbMinutes: this.gbMsAwake / MINUTE_MS,
      gbMinutesAlwaysOn: this.gbMsAlwaysOn / MINUTE_MS,
      wakes: this.wakes,
      sleeps: this.sleeps,
    };
  }
}
