import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  validateResearchExperimentRecord,
  validateResearchPreregistration,
} from "../src/core/research-experiment-record";

it.each([
  ["conditions", "model_ids", "MODEL"],
  ["conditions", "tool_ids", "TOOL"],
  ["controls", "condition_ids", "CONTROL"],
] as const)("preserves the domain error for duplicate %s.%s", (collection, field, kind) => {
  const record = JSON.parse(readFileSync(new URL(
    "./fixtures/research-experiment.negative.synthetic.v1.json", import.meta.url,
  ), "utf8"));
  const plan = record.preregistration;
  const entry = plan[collection].find((row: Record<string, string[]>) => row[field].length > 0);
  entry[field].push(entry[field][0]);
  const expected = { code: `RESEARCH_DUPLICATE_${kind}_REFERENCE`, status: 422 };
  expect.soft(() => validateResearchPreregistration(plan))
    .toThrow(expect.objectContaining(expected));
  expect.soft(() => validateResearchExperimentRecord(record))
    .toThrow(expect.objectContaining(expected));
});

// A roster duplicate and a reference duplicate of the same id, mixed: on
// main the roster check runs first, so the roster code wins. The
// schema-level duplicate rejection must not jump the queue.
it.each([
  ["models", "id", "conditions", "model_ids", "MODEL"],
  ["tools", "id", "conditions", "tool_ids", "TOOL"],
] as const)(
  "returns the roster code when a %s duplicate and a %s duplicate are mixed",
  (rosterField, rosterIdField, collection, field, kind) => {
    const record = JSON.parse(readFileSync(new URL(
      "./fixtures/research-experiment.negative.synthetic.v1.json", import.meta.url,
    ), "utf8"));
    const plan = record.preregistration;
    const entry = plan[collection].find((row: Record<string, string[]>) => row[field].length > 0);
    const mixed = {
      ...plan,
      [rosterField]: [...plan[rosterField], plan[rosterField][0]],
      [collection]: plan[collection].map((row: Record<string, string[]>) =>
        row === entry ? { ...row, [field]: [...row[field], row[field][0]] } : row,
      ),
    };
    const expected = { code: `RESEARCH_DUPLICATE_${kind}`, status: 422 };
    expect.soft(() => validateResearchPreregistration(mixed))
      .toThrow(expect.objectContaining(expected));
    expect.soft(() => validateResearchExperimentRecord({ ...record, preregistration: mixed }))
      .toThrow(expect.objectContaining(expected));
  },
);

// Compatibility with main's precedence (review on #984): a structural
// failure keeps the generic code even when the raw plan also carries a
// roster duplicate — the roster check must not jump ahead of a parse
// failure it did not cause.
it("returns the generic code when a structural failure mixes with a roster duplicate", () => {
  const record = JSON.parse(readFileSync(new URL(
    "./fixtures/research-experiment.negative.synthetic.v1.json", import.meta.url,
  ), "utf8"));
  const mixed = {
    ...record.preregistration,
    registered_at: "not-a-date",
    models: [...record.preregistration.models, record.preregistration.models[0]],
  };
  expect.soft(() => validateResearchPreregistration(mixed))
    .toThrow(expect.objectContaining({ code: "RESEARCH_PREREGISTRATION_INVALID", status: 422 }));
  expect.soft(() => validateResearchExperimentRecord({ ...record, preregistration: mixed }))
    .toThrow(expect.objectContaining({ code: "RESEARCH_RECORD_INVALID", status: 422 }));
});

// ...and a coverage failure wins over a reference duplicate: on main the
// domain validator reports RESEARCH_CONTROL_COVERAGE before it ever reaches
// the per-control reference check.
it("returns the coverage code when a coverage failure mixes with a reference duplicate", () => {
  const record = JSON.parse(readFileSync(new URL(
    "./fixtures/research-experiment.negative.synthetic.v1.json", import.meta.url,
  ), "utf8"));
  const plan = record.preregistration;
  const controls = plan.controls.map((row: Record<string, unknown>) => ({ ...row }));
  const entryIndex = controls.findIndex(
    (row: Record<string, string[]>) => row.condition_ids.length > 0,
  );
  const entry = controls[entryIndex];
  controls[entryIndex] = {
    ...entry,
    condition_ids: [...entry.condition_ids, entry.condition_ids[0]],
  };
  // Duplicate one control name so the set no longer covers RESEARCH_CONTROLS,
  // keeping all 7 rows: the schema requires exactly 7 structurally, so a
  // coverage failure can only come from the names, not the count. The rename
  // targets a row other than the entry, so the repeated reference stays in.
  const renameIndex = entryIndex === 0 ? controls.length - 1 : 0;
  controls[renameIndex] = {
    ...controls[renameIndex],
    control: controls[entryIndex].control,
  };
  const mixed = { ...plan, controls };
  expect.soft(() => validateResearchPreregistration(mixed))
    .toThrow(expect.objectContaining({ code: "RESEARCH_CONTROL_COVERAGE", status: 422 }));
  expect.soft(() => validateResearchExperimentRecord({ ...record, preregistration: mixed }))
    .toThrow(expect.objectContaining({ code: "RESEARCH_CONTROL_COVERAGE", status: 422 }));
});
