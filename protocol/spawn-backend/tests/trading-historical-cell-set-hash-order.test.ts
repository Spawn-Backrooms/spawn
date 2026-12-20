import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import type {
  HistoricalCell,
  HistoricalRegistration,
} from "../src/trading/historical-evaluation-contracts";
import { createInference } from "../src/trading/historical-evaluation-kernel";

// createInference only reads the family shape (splits/stresses/arms), the
// inference seed, and each cell's id/registration_hash/state, so a minimal
// registration with terminal cells exercises the real set-hash path.
const registration = {
  splits: [{ partition: "train" }, { partition: "calibration" }, { partition: "final" }],
  stresses: [{ id: "stress-a" }, { id: "stress-b" }],
  arms: ["sentiment-flow", "control"],
  inference: { seed: 271828 },
} as unknown as HistoricalRegistration;

function terminalCells(): HistoricalCell[] {
  const registrationHash = hash(registration);
  const cells: HistoricalCell[] = [];
  for (const split of registration.splits)
    for (const stress of registration.stresses)
      for (const arm of registration.arms)
        cells.push({
          id: hash({
            registration_hash: registrationHash,
            partition: split.partition,
            stress: stress.id,
            arm,
          }),
          registration_hash: registrationHash,
          state: "complete",
        } as unknown as HistoricalCell);
  return cells;
}

describe("historical cell set hash", () => {
  it("is the same for the same terminal cells supplied in another order", () => {
    const cells = terminalCells();
    const expected = createInference(registration, cells).cells_hash;
    expect(createInference(registration, [...cells].reverse()).cells_hash).toBe(expected);
    const rotated = [...cells.slice(5), ...cells.slice(0, 5)];
    expect(createInference(registration, rotated).cells_hash).toBe(expected);
  });

  it("still changes when a cell in the set changes", () => {
    const cells = terminalCells();
    const changed = cells.map((cell, index) =>
      index === 0 ? ({ ...cell, state: "partial" } as HistoricalCell) : cell,
    );
    expect(createInference(registration, changed).cells_hash).not.toBe(
      createInference(registration, cells).cells_hash,
    );
  });
});
