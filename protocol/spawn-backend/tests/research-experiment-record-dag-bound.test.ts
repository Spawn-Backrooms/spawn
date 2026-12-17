import { describe, expect, it } from "vitest";
import { DomainError } from "../src/common";
import {
  validateResearchExperimentRecord,
  validateResearchPreregistration,
} from "../src/core/research-experiment-record";

// A shared-object DAG is acyclic and tiny in memory (one object per level),
// but its JSON encoding doubles at every level. The byte bound must refuse
// it from the expansion budget, not by materializing the whole encoding
// first: at depth 30 the encoding is gigabytes from 31 objects.
function dag(depth: number): unknown {
  let value: unknown = { leaf: "x" };
  for (let i = 0; i < depth; i++) value = { a: value, b: value };
  return value;
}

describe("research record byte bound on shared-object inputs", () => {
  it("refuses a doubling DAG as too large without expanding it", () => {
    let caught: unknown;
    try {
      validateResearchPreregistration(dag(30));
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).code).toBe("RESEARCH_RECORD_TOO_LARGE");
    expect((caught as DomainError).status).toBe(413);
  });

  it("still reports a small shared DAG as invalid, not too large", () => {
    let caught: unknown;
    try {
      validateResearchPreregistration(dag(4));
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).code).toBe("RESEARCH_PREREGISTRATION_INVALID");
  });

  it("charges the exact encoded byte length at the bound", () => {
    // {"pad":"..."} is 10 bytes of overhead; each é is 2 UTF-8 bytes and
    // each control character escapes to 6, so these land exactly on the
    // 1 MiB bound (invalid schema, not too large) and one step past it.
    const code = (value: unknown): string => {
      try {
        validateResearchPreregistration(value);
      } catch (err) {
        return (err as DomainError).code;
      }
      return "accepted";
    };
    expect(code({ pad: "é".repeat(524_283) })).toBe(
      "RESEARCH_PREREGISTRATION_INVALID",
    );
    expect(code({ pad: "é".repeat(524_284) })).toBe("RESEARCH_RECORD_TOO_LARGE");
    expect(code({ pad: "\u0001".repeat(174_761) })).toBe(
      "RESEARCH_PREREGISTRATION_INVALID",
    );
    expect(code({ pad: "\u0001".repeat(174_762) })).toBe(
      "RESEARCH_RECORD_TOO_LARGE",
    );
  });

  it("still reports a cyclic input as not JSON", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    let caught: unknown;
    try {
      validateResearchPreregistration(cyclic);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).code).toBe("RESEARCH_RECORD_NOT_JSON");
  });

  it("reports primitive and boxed BigInts as non-JSON through either validator", () => {
    const actual: string[] = [];
    for (const validate of [
      validateResearchPreregistration,
      validateResearchExperimentRecord,
    ]) {
      for (const value of [1n, Object(1n), { nested: Object(1n) }]) {
        try {
          validate(value);
          actual.push("accepted");
        } catch (error) {
          expect(error).toBeInstanceOf(DomainError);
          expect((error as DomainError).status).toBe(422);
          actual.push((error as DomainError).code);
        }
      }
    }
    expect(actual).toEqual(Array<string>(6).fill("RESEARCH_RECORD_NOT_JSON"));
  });
});
