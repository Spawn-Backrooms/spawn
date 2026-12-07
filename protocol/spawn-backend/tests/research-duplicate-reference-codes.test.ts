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
