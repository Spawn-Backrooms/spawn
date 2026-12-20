import {
  attemptTextKey,
  RESEARCH_CONTROLS,
  RESEARCH_EXPERIMENT_LIMITS,
  RESEARCH_MATCHING_DIMENSIONS,
  RESEARCH_RESOURCE_CATEGORIES,
  researchExperimentRecord,
  researchPreregistration,
  type ResearchExperimentRecord,
  type ResearchPreregistration,
} from "../../../src/api/researchExperimentSchemas";
import { assert, DomainError, hash } from "../common";

function unique(values: readonly string[], code: string): void {
  assert(new Set(values).size === values.length, code, 422);
}

function sameMembers(actual: readonly string[], expected: readonly string[]): boolean {
  const expectedSet = new Set(expected);
  return actual.length === expected.length && new Set(actual).size === actual.length &&
    actual.every((value) => expectedSet.has(value));
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// The byte bound is charged against the JSON encoding without building it:
// a shared-object DAG is acyclic and tiny in memory, yet JSON.stringify
// re-expands it at every reference, so a few dozen doubling levels would
// materialize gigabytes before the size check could refuse the record.
// Charge each node, key and escaped string against the record budget as
// the traversal reaches it and stop as soon as the budget is spent, the
// same expansion bound common.ts canonical() applies. The traversal is
// iterative so deep nesting cannot overflow the stack either.
function bounded(value: unknown): void {
  let remaining = RESEARCH_EXPERIMENT_LIMITS.recordBytes;
  const charge = (bytes: number): void => {
    remaining -= bytes;
    if (remaining < 0) throw new DomainError("RESEARCH_RECORD_TOO_LARGE", 413);
  };
  const notJson = (): never => {
    throw new DomainError("RESEARCH_RECORD_NOT_JSON", 422);
  };
  // Exact UTF-8 byte length of JSON.stringify(text), quotes included.
  const stringBytes = (text: string): number => {
    // Every code unit encodes to at least one byte, so a longer string
    // than the remaining budget is refused without scanning it.
    if (text.length + 2 > remaining) charge(text.length + 2);
    let total = 2;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code === 0x22 || code === 0x5c || code === 0x08 || code === 0x09 ||
          code === 0x0a || code === 0x0c || code === 0x0d) total += 2;
      else if (code < 0x20) total += 6;
      else if (code >= 0xd800 && code <= 0xdbff) {
        const next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) { total += 4; i++; }
        else total += 6; // a lone surrogate encodes as \udXXX
      } else if (code >= 0xdc00 && code <= 0xdfff) total += 6;
      else total += code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
    }
    return total;
  };
  type Frame = {
    raw: object;
    unwrapped: object;
    items: unknown[] | null;
    keys: string[] | null;
    source: Record<string, unknown> | null;
    index: number;
    emitted: number;
  };
  const path = new Set<object>();
  const stack: Frame[] = [];
  // Returns false when JSON.stringify would omit the value (undefined,
  // function or symbol, after any toJSON), true when it was charged or a
  // container frame was pushed for it.
  const enter = (raw: unknown, key: string): boolean => {
    let v = raw;
    if (v !== null && (typeof v === "object" || typeof v === "function")) {
      const toJSON = (v as { toJSON?: unknown }).toJSON;
      if (typeof toJSON === "function")
        v = (toJSON as (k: string) => unknown).call(v, key);
    }
    if (v === undefined || typeof v === "function" || typeof v === "symbol")
      return false;
    if (typeof v === "bigint") notJson();
    if (v === null) { charge(4); return true; }
    if (typeof v === "boolean") { charge(v ? 4 : 5); return true; }
    if (typeof v === "number") {
      charge(Number.isFinite(v) ? String(v).length : 4);
      return true;
    }
    if (typeof v === "string") { charge(stringBytes(v)); return true; }
    const object = v as object;
    if (path.has(object) ||
        (raw !== null && typeof raw === "object" && path.has(raw)))
      notJson();
    // JSON.stringify throws on a boxed BigInt just like a primitive one;
    // verify the internal slot so a spoofed Symbol.toStringTag is not enough.
    if (Object.prototype.toString.call(object) === "[object BigInt]") {
      try {
        BigInt.prototype.valueOf.call(object);
        notJson();
      } catch (err) {
        if (err instanceof DomainError) throw err;
      }
    }
    if (object instanceof Number || object instanceof Boolean) {
      const primitive = object.valueOf();
      charge(typeof primitive === "number"
        ? (Number.isFinite(primitive) ? String(primitive).length : 4)
        : primitive ? 4 : 5);
      return true;
    }
    if (object instanceof String) {
      charge(stringBytes(object.valueOf()));
      return true;
    }
    charge(2); // the brackets or braces
    if (raw !== null && typeof raw === "object") path.add(raw);
    path.add(object);
    if (Array.isArray(object)) {
      stack.push({
        raw: raw as object, unwrapped: object, items: object,
        keys: null, source: null, index: 0, emitted: 0,
      });
    } else {
      stack.push({
        raw: raw as object, unwrapped: object, items: null,
        keys: Object.keys(object),
        source: object as Record<string, unknown>, index: 0, emitted: 0,
      });
    }
    return true;
  };
  try {
    if (!enter(value, "")) notJson();
    while (stack.length) {
      const frame = stack[stack.length - 1]!;
      if (frame.items) {
        if (frame.index >= frame.items.length) {
          stack.pop();
          path.delete(frame.raw);
          path.delete(frame.unwrapped);
          continue;
        }
        const index = frame.index++;
        if (index > 0) charge(1); // comma
        if (!enter(frame.items[index], String(index))) charge(4); // null
      } else {
        if (frame.index >= frame.keys!.length) {
          stack.pop();
          path.delete(frame.raw);
          path.delete(frame.unwrapped);
          continue;
        }
        const key = frame.keys![frame.index++]!;
        // An omitted property charges neither its key nor a comma, exactly
        // as JSON.stringify drops it; charge both only once the value is
        // known to be emitted.
        if (enter(frame.source![key], key)) {
          if (frame.emitted > 0) charge(1); // comma
          charge(stringBytes(key) + 1); // quoted key and colon
          frame.emitted++;
        }
      }
    }
  } catch (error) {
    if (error instanceof DomainError) throw error;
    notJson();
  }
}

function snapshotBounded(value: unknown, invalidCode: string): unknown {
  assert(typeof value !== "function" && typeof value !== "symbol", "RESEARCH_RECORD_NOT_JSON", 422);
  let snapshot: unknown;
  try {
    snapshot = structuredClone(value);
  } catch {
    throw new DomainError(invalidCode, 422);
  }
  bounded(snapshot);
  return snapshot;
}

export function validateResearchPreregistration(value: unknown): ResearchPreregistration {
  const snapshot = snapshotBounded(value, "RESEARCH_PREREGISTRATION_INVALID");
  const parsed = researchPreregistration.safeParse(snapshot);
  if (!parsed.success) {
    // Duplicate references are now also schema issues, but their public
    // typed codes predate that: when they are the only failure, keep
    // reporting RESEARCH_DUPLICATE_*_REFERENCE instead of the generic
    // invalid code. Any other issue keeps the generic code.
    const referenceCode = (path: readonly PropertyKey[]): string | null => {
      if (path.length !== 4 || typeof path[1] !== "number" || typeof path[3] !== "number")
        return null;
      if (path[0] === "conditions" && path[2] === "model_ids")
        return "RESEARCH_DUPLICATE_MODEL_REFERENCE";
      if (path[0] === "conditions" && path[2] === "tool_ids")
        return "RESEARCH_DUPLICATE_TOOL_REFERENCE";
      if (path[0] === "controls" && path[2] === "condition_ids")
        return "RESEARCH_DUPLICATE_CONTROL_REFERENCE";
      return null;
    };
    // Endpoint comparisons are schema issues too, tagged with
    // params.research_endpoint_comparison, and keep their own code. The
    // domain checks reference lists first, so a reference code wins.
    const endpointComparison = (issue: (typeof parsed.error.issues)[number]) =>
      issue.code === "custom" &&
      (issue as { params?: { research_endpoint_comparison?: unknown } }).params
        ?.research_endpoint_comparison === true;
    const issues = parsed.error.issues;
    const codes = issues.map((issue) => referenceCode(issue.path));
    // The tagged schema refusals added by this change must not jump
    // the domain queue: when they are the only schema problems (with
    // any duplicate-reference / endpoint issues), fall through to the
    // domain checks below on the snapshot, which refuse in their exact
    // original order -- duplicate ids, control/matching coverage,
    // per-condition and per-control references, matched components,
    // holdout overlap, endpoint comparisons last -- exactly as the
    // base validator did for mixed-defect preregistrations. Every
    // tagged code is refused by a check below before this can return.
    const taggedCodes = [
      "RESEARCH_COMPONENT_REFERENCE",
      "RESEARCH_CONTROL_REFERENCE",
      "RESEARCH_CONTROL_DISPOSITION",
      "RESEARCH_MATCHED_COMPONENTS_DIFFER",
      "RESEARCH_HOLDOUT_OVERLAP",
      "RESEARCH_CONTROL_COVERAGE",
      "RESEARCH_MATCHING_COVERAGE",
      "RESEARCH_ANALYSIS_UNIT_MISMATCH",
      "RESEARCH_SHARING_REQUIRES_CLUSTER",
      "RESEARCH_PHASE_SAMPLING_MISMATCH",
      "RESEARCH_SAMPLE_SIZE_NOT_FROZEN",
      "RESEARCH_HOLDOUT_REQUIRED",
    ];
    const taggedOnly =
      issues.length > 0 &&
      issues.every((issue, i) => {
        const code = (issue as { params?: { researchCode?: unknown } })
          .params?.researchCode;
        return (
          codes[i] !== null ||
          endpointComparison(issue) ||
          (typeof code === "string" && taggedCodes.includes(code))
        );
      });
    const isTagged = (issue: (typeof issues)[number]) => {
      const code = (issue as { params?: { researchCode?: unknown } })
        .params?.researchCode;
      return typeof code === "string" && taggedCodes.includes(code);
    };
    const hasTagged = issues.some(isTagged);
    // A pre-existing duplicate-reference / endpoint issue competing
    // with a tagged one keeps the old parse-stage refusal: on the
    // base validator that issue threw before any domain coverage
    // check, so falling through would change the reported code.
    const existingCode = issues
      .map((issue, i) => (isTagged(issue) ? null : codes[i]))
      .find((code) => code !== null);
    const hasExisting =
      existingCode !== undefined ||
      issues.some((issue) => !isTagged(issue) && endpointComparison(issue));
    if (taggedOnly && hasTagged && hasExisting) {
      throw new DomainError(
        existingCode ?? "RESEARCH_ENDPOINT_COMPARISON",
        422,
      );
    }
    if (!taggedOnly || !hasTagged) {
      assert(
        issues.length > 0 &&
          issues.every((issue, i) => codes[i] !== null || endpointComparison(issue)),
        "RESEARCH_PREREGISTRATION_INVALID",
        422,
      );
      throw new DomainError(
        codes.find((code) => code !== null) ?? "RESEARCH_ENDPOINT_COMPARISON",
        422,
      );
    }
  }
  const plan = parsed.success
    ? parsed.data
    : (snapshot as ResearchPreregistration);
  bounded(plan);
  for (const [kind, values] of [
    ["MODEL", plan.models.map((item) => item.id)],
    ["TOOL", plan.tools.map((item) => item.id)],
    ["CONDITION", plan.conditions.map((item) => item.condition_id)],
    ["TASK", plan.tasks.map((item) => item.task_id)],
    ["ENDPOINT", plan.endpoints.map((item) => item.endpoint_id)],
  ] as const) unique(values, `RESEARCH_DUPLICATE_${kind}`);
  assert(sameMembers(plan.controls.map((item) => item.control), RESEARCH_CONTROLS),
    "RESEARCH_CONTROL_COVERAGE", 422);
  assert(sameMembers(plan.matching.map((item) => item.dimension), RESEARCH_MATCHING_DIMENSIONS),
    "RESEARCH_MATCHING_COVERAGE", 422);
  const conditions = new Set(plan.conditions.map((item) => item.condition_id));
  const models = new Set(plan.models.map((item) => item.id));
  const tools = new Set(plan.tools.map((item) => item.id));
  for (const condition of plan.conditions) {
    unique(condition.model_ids, "RESEARCH_DUPLICATE_MODEL_REFERENCE");
    unique(condition.tool_ids, "RESEARCH_DUPLICATE_TOOL_REFERENCE");
    assert(condition.model_ids.every((item) => models.has(item)) &&
      condition.tool_ids.every((item) => tools.has(item)), "RESEARCH_COMPONENT_REFERENCE", 422);
  }
  for (const control of plan.controls) {
    unique(control.condition_ids, "RESEARCH_DUPLICATE_CONTROL_REFERENCE");
    assert(control.condition_ids.every((item) => conditions.has(item)), "RESEARCH_CONTROL_REFERENCE", 422);
    assert(control.disposition === "included" ? control.condition_ids.length > 0 : control.condition_ids.length === 0,
      "RESEARCH_CONTROL_DISPOSITION", 422);
  }
  for (const [dimension, field] of [["model_versions", "model_ids"], ["tool_versions", "tool_ids"]] as const) {
    if (plan.matching.find((item) => item.dimension === dimension)?.status === "matched")
      assert(plan.conditions.every((item) => sameMembers(item[field], plan.conditions[0][field])),
        "RESEARCH_MATCHED_COMPONENTS_DIFFER", 422);
  }
  assert(plan.assignment.unit === plan.assignment.analysis_unit, "RESEARCH_ANALYSIS_UNIT_MISMATCH", 422);
  assert(!plan.assignment.sharing_interference || plan.assignment.unit !== "room",
    "RESEARCH_SHARING_REQUIRES_CLUSTER", 422);
  const practice = new Set(plan.tasks.filter((item) => item.split === "practice").map((item) => item.artifact.sha256));
  assert(plan.tasks.every((item) => item.split !== "heldout" || !practice.has(item.artifact.sha256)),
    "RESEARCH_HOLDOUT_OVERLAP", 422);
  assert(plan.phase === plan.sampling.kind, "RESEARCH_PHASE_SAMPLING_MISMATCH", 422);
  if (plan.sampling.kind === "confirmatory") {
    assert(Date.parse(plan.sampling.locked_at) <= Date.parse(plan.registered_at),
      "RESEARCH_SAMPLE_SIZE_NOT_FROZEN", 422);
    assert(plan.tasks.some((item) => item.split === "heldout"), "RESEARCH_HOLDOUT_REQUIRED", 422);
  }
  for (const endpoint of plan.endpoints)
    assert(conditions.has(endpoint.control_condition_id) && conditions.has(endpoint.treatment_condition_id) &&
      endpoint.control_condition_id !== endpoint.treatment_condition_id,
    "RESEARCH_ENDPOINT_COMPARISON", 422);
  return plan;
}

export function hashResearchPreregistration(value: unknown): string {
  return hash(validateResearchPreregistration(value));
}

export function hashResearchAssignmentManifest(record: Pick<ResearchExperimentRecord, "assignments" | "attempts">): string {
  try {
    assert(record !== null && typeof record === "object" && !Array.isArray(record), "RESEARCH_RECORD_INVALID", 422);
    const assignmentsRaw = record.assignments;
    const attemptsRaw = record.attempts;
    assert(Array.isArray(assignmentsRaw) && Array.isArray(attemptsRaw), "RESEARCH_RECORD_INVALID", 422);
    const assignments: Array<{
      assignment_id: string;
      unit_id: string;
      lineage_id: string;
      condition_id: string;
      attempt_ids: string[];
    }> = [];
    for (let i = 0; i < assignmentsRaw.length; i++) {
      assert(Object.hasOwn(assignmentsRaw, i), "RESEARCH_RECORD_INVALID", 422);
      const item = assignmentsRaw[i];
      assert(item !== null && typeof item === "object" && !Array.isArray(item), "RESEARCH_RECORD_INVALID", 422);
      const { assignment_id, unit_id, lineage_id, condition_id, attempt_ids } = item as Record<string, unknown>;
      assert(
        typeof assignment_id === "string" &&
          typeof unit_id === "string" &&
          typeof lineage_id === "string" &&
          typeof condition_id === "string" &&
          Array.isArray(attempt_ids),
        "RESEARCH_RECORD_INVALID",
        422,
      );
      const normalizedIds: string[] = [];
      for (let j = 0; j < attempt_ids.length; j++) {
        assert(Object.hasOwn(attempt_ids, j), "RESEARCH_RECORD_INVALID", 422);
        const attemptId = attempt_ids[j];
        assert(typeof attemptId === "string", "RESEARCH_RECORD_INVALID", 422);
        normalizedIds.push(attemptId);
      }
      assignments.push({
        assignment_id,
        unit_id,
        lineage_id,
        condition_id,
        attempt_ids: normalizedIds.sort(),
      });
    }
    const attempts: Array<{ attempt_id: string; assignment_id: string; task_id: string }> = [];
    for (let i = 0; i < attemptsRaw.length; i++) {
      assert(Object.hasOwn(attemptsRaw, i), "RESEARCH_RECORD_INVALID", 422);
      const item = attemptsRaw[i];
      assert(item !== null && typeof item === "object" && !Array.isArray(item), "RESEARCH_RECORD_INVALID", 422);
      const { attempt_id, assignment_id, task_id } = item as Record<string, unknown>;
      assert(
        typeof attempt_id === "string" &&
          typeof assignment_id === "string" &&
          typeof task_id === "string",
        "RESEARCH_RECORD_INVALID",
        422,
      );
      attempts.push({ attempt_id, assignment_id, task_id });
    }
    // Order independence must cover the whole entry, not only its id:
    // sorting by id alone leaves entries that share an id in caller
    // order (Array.prototype.sort is stable), so the same manifest
    // permuted hashed differently and a frozen manifest could read as
    // changed. Break id ties on the remaining fields.
    const compareAttemptIds = (a: string[], b: string[]): number => {
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        const order = compareIds(a[i], b[i]);
        if (order) return order;
      }
      return a.length - b.length;
    };
    return hash({
      assignments: assignments.sort(
        (a, b) =>
          compareIds(a.assignment_id, b.assignment_id) ||
          compareIds(a.unit_id, b.unit_id) ||
          compareIds(a.lineage_id, b.lineage_id) ||
          compareIds(a.condition_id, b.condition_id) ||
          compareAttemptIds(a.attempt_ids, b.attempt_ids),
      ),
      attempts: attempts.sort(
        (a, b) =>
          compareIds(a.attempt_id, b.attempt_id) ||
          compareIds(a.assignment_id, b.assignment_id) ||
          compareIds(a.task_id, b.task_id),
      ),
    });
  } catch {
    throw new DomainError("RESEARCH_RECORD_INVALID", 422);
  }
}

export interface ResearchRecordValidationOptions {
  expectedPreregistrationHash?: string;
}

function readValidationOptions(
  options: unknown,
): { expectedPreregistrationHash?: string } {
  try {
    assert(
      options !== null && typeof options === "object" && !Array.isArray(options),
      "RESEARCH_RECORD_INVALID",
      422,
    );
    const expectedPreregistrationHash = (options as ResearchRecordValidationOptions)
      .expectedPreregistrationHash;
    assert(
      expectedPreregistrationHash === undefined ||
        typeof expectedPreregistrationHash === "string",
      "RESEARCH_RECORD_INVALID",
      422,
    );
    return expectedPreregistrationHash === undefined
      ? {}
      : { expectedPreregistrationHash };
  } catch {
    throw new DomainError("RESEARCH_RECORD_INVALID", 422);
  }
}

export function validateResearchExperimentRecord(
  value: unknown,
  options: ResearchRecordValidationOptions = {},
): ResearchExperimentRecord {
  const resolvedOptions = readValidationOptions(options);
  const snapshot = snapshotBounded(value, "RESEARCH_RECORD_INVALID");
  const parsed = researchExperimentRecord.safeParse(snapshot);
  if (!parsed.success) {
    // Schema-alone refusals tagged with params.researchCode preserve the
    // domain validator's typed refusal instead of collapsing to
    // RESEARCH_RECORD_INVALID: a record whose only schema problems are
    // tagged refusals (or duplicate ids, tagged researchDuplicateCode)
    // falls through to the domain checks below, which refuse it in the
    // domain's own order -- preregistration hash and assignment manifest
    // first -- exactly as the base validator did for mixed-defect
    // records. Every tagged code below is refused by a check below
    // before this function can return. Preserve the owned snapshot.
    const order: Record<string, readonly [number, number]> = {
      RESEARCH_RECORD_BEFORE_REGISTRATION: [0, 0],
      RESEARCH_COMPONENT_REFERENCE: [0, 1],
      RESEARCH_CONTROL_REFERENCE: [0, 1],
      RESEARCH_CONTROL_DISPOSITION: [0, 1],
      RESEARCH_MATCHED_COMPONENTS_DIFFER: [0, 1],
      RESEARCH_HOLDOUT_OVERLAP: [0, 1],
      RESEARCH_CONTROL_COVERAGE: [0, 1],
      RESEARCH_MATCHING_COVERAGE: [0, 1],
      RESEARCH_ANALYSIS_UNIT_MISMATCH: [0, 1],
      RESEARCH_SHARING_REQUIRES_CLUSTER: [0, 1],
      RESEARCH_PHASE_SAMPLING_MISMATCH: [0, 1],
      RESEARCH_SAMPLE_SIZE_NOT_FROZEN: [0, 1],
      RESEARCH_HOLDOUT_REQUIRED: [0, 1],
      RESEARCH_ATTEMPT_LEDGER_INCOMPLETE: [1, 0],
      RESEARCH_ASSIGNMENT_CONDITION: [2, 0],
      RESEARCH_ELIGIBLE_ASSIGNMENT_WITHOUT_ATTEMPTS: [2, 1],
      RESEARCH_ATTEMPT_ASSIGNMENT: [3, 0],
      RESEARCH_ATTEMPT_TASK: [3, 1],
      RESEARCH_MEASUREMENT_COVERAGE: [3, 2],
      RESEARCH_EVIDENCE_MODE_MISMATCH: [3, 3],
      RESEARCH_UNSTARTED_TIMESTAMPS: [3, 4],
      RESEARCH_UNKNOWN_IS_NOT_OBSERVED: [3, 5],
      RESEARCH_TERMINAL_TIMESTAMPS: [3, 6],
      RESEARCH_TERMINAL_EVIDENCE_MISSING: [3, 7],
      RESEARCH_CLOSED_WITH_PLANNED_ATTEMPTS: [3, 8],
      RESEARCH_ATTEMPT_OUTSIDE_REGISTRATION: [3, 9],
      RESEARCH_ATTEMPT_TIME_ORDER: [3, 10],
      RESEARCH_RESOURCE_ATTEMPT: [4, 0],
      RESEARCH_UNSTARTED_RESOURCE_USAGE: [4, 1],
      RESEARCH_INHERITED_COST_BINDING: [4, 2],
      RESEARCH_TRANSFER_DUPLICATES_USAGE: [4, 3],
      RESEARCH_HUMAN_EFFORT_MISSING: [4, 4],
      RESEARCH_HUMAN_EFFORT_MISFILED: [4, 4],
      RESEARCH_RECORDED_RESOURCE_MISSING: [5, 0],
      RESEARCH_RESOURCE_NOT_APPLICABLE: [5, 1],
      RESEARCH_RECORDED_RESOURCE_ZERO: [5, 2],
      RESEARCH_PROVIDER_COST_UNACCOUNTED: [6, 0],
      RESEARCH_SERVING_COST_UNACCOUNTED: [6, 1],
      RESEARCH_INHERITED_COST_UNACCOUNTED: [6, 1],
      RESEARCH_ANALYSIS_COVERAGE: [7, 0],
      RESEARCH_ANALYSIS_ENDPOINT: [8, 0],
      RESEARCH_ANALYSIS_DROPPED_ATTEMPT: [8, 1],
      RESEARCH_INELIGIBLE_ANALYSIS: [8, 2],
      RESEARCH_ANALYSIS_WRONG_COMPARISON: [8, 3],
      RESEARCH_MISSING_MEASUREMENT_INCLUDED: [8, 4],
      RESEARCH_CONFIRMATORY_HOLDOUT_INVALID: [8, 5],
      RESEARCH_COMPARISON_INCOMPLETE: [8, 6],
      RESEARCH_CONFIRMATORY_SAMPLE_INCOMPLETE: [8, 7],
      RESEARCH_DECISIVE_FINDING_CONTRADICTED: [8, 8],
    };
    const tagged = parsed.error.issues.map((issue) => {
      const params = (
        issue as {
          params?: {
            researchCode?: unknown;
            researchDuplicateCode?: unknown;
            researchDomainCode?: unknown;
          };
        }
      ).params;
      return {
        code: params?.researchCode,
        duplicate: params?.researchDuplicateCode,
        domain: params?.researchDomainCode,
      };
    });
    const taggedOnly =
      tagged.length > 0 &&
      tagged.every(
        (item) =>
          (typeof item.code === "string" && item.code in order) ||
          typeof item.duplicate === "string" ||
          typeof item.domain === "string",
      );
    assert(taggedOnly, "RESEARCH_RECORD_INVALID", 422);
  }
  const record = parsed.success ? parsed.data : snapshot as ResearchExperimentRecord;
  bounded(record);
  const plan = validateResearchPreregistration(record.preregistration);
  assert(record.preregistration_sha256 === hash(plan), "RESEARCH_PREREGISTRATION_CHANGED", 422);
  if (resolvedOptions.expectedPreregistrationHash !== undefined)
    assert(record.preregistration_sha256 === resolvedOptions.expectedPreregistrationHash,
      "RESEARCH_PREREGISTRATION_NOT_EXPECTED", 422);
  assert(plan.assignment_manifest_sha256 === hashResearchAssignmentManifest(record),
    "RESEARCH_ASSIGNMENT_MANIFEST_CHANGED", 422);
  const registeredAt = Date.parse(plan.registered_at);
  const recordedAt = Date.parse(record.recorded_at);
  assert(recordedAt >= registeredAt, "RESEARCH_RECORD_BEFORE_REGISTRATION", 422);
  unique(record.assignments.map((item) => item.assignment_id), "RESEARCH_DUPLICATE_ASSIGNMENT");
  unique(record.assignments.map((item) => item.unit_id), "RESEARCH_DUPLICATE_ASSIGNMENT_UNIT");
  if (plan.assignment.unit === "lineage")
    unique(record.assignments.map((item) => item.lineage_id), "RESEARCH_DUPLICATE_LINEAGE_UNIT");
  unique(record.attempts.map((item) => item.attempt_id), "RESEARCH_DUPLICATE_ATTEMPT");
  const expectedAttempts = record.assignments.flatMap((item) => item.attempt_ids);
  unique(expectedAttempts, "RESEARCH_ATTEMPT_ASSIGNED_TWICE");
  const attempts = new Map(record.attempts.map((item) => [item.attempt_id, item]));
  assert(sameMembers([...attempts.keys()], expectedAttempts), "RESEARCH_ATTEMPT_LEDGER_INCOMPLETE", 422);
  // One execution listed twice under two attempt ids is still one
  // execution: the ledger must contain exactly the manifest attempts,
  // each recording its own run, so a second listing of the same task,
  // status, evidence and measurements under a fresh attempt id must
  // not stand as another independent unit -- or as the other side of
  // the comparison -- in an analysis. Execution identity is
  // everything the attempt records about its run -- task, status,
  // holdout exposure, evidence classes, evidence digests, native
  // references and measurements -- with artifact identity by content
  // digest, so an alias reference or version label over the same
  // evidence does not split one execution into two. The attempt and
  // assignment ids are the minted identities and do not separate the
  // entries; the status reason is a label for the recorded outcome.
  // Timestamps describe the run rather than evidence it, so they do
  // not separate the entries either. An attempt that has not started
  // records no execution yet, so planned repeats of one task stay
  // accepted, as does a genuine rerun carrying its own evidence.
  // Placed after the ledger completeness assert so a repeated
  // attempt id and an incomplete ledger keep their refusals.
  // One execution listed twice under two attempt ids is still one
  // execution when the second listing runs an alias listing of the
  // same heldout content, respells the missing-measurement reason, or
  // lists the same evidence twice: the ledger must contain exactly
  // the manifest attempts, each recording its own run, so a re-listed
  // execution must not stand as another independent unit -- or as the
  // other side of the comparison -- in an analysis. Task identity is
  // the heldout content digest, as holdout overlap and the
  // contamination rules already treat it across listings; evidence
  // classes, evidence, and native references are compared as sets,
  // so listing one class or artifact twice does not split one
  // execution into two; measurements are ordered by their whole
  // entry, so reordering two measurements on one endpoint does not
  // split one either; and a missing reason is compared under the
  // attempt text fold, so a respelled reason names the same recorded
  // outcome. The attempt
  // and assignment ids are the minted identities and do not separate
  // the entries; the status reason is a label for the recorded
  // outcome, and timestamps describe the run rather than evidence
  // it. An attempt that has not started records no execution yet, so
  // planned repeats of one task stay accepted, as does a genuine
  // rerun carrying its own evidence. An exact re-listing under the
  // same task and labels keeps its own refusal: this covers the
  // remainder whose content definition repeats while its exact
  // definition differs. Placed after the ledger completeness assert
  // so a repeated attempt id and an incomplete ledger keep their
  // refusals.
  const taskDigests = new Map(plan.tasks.map((item) => [item.task_id, item.artifact.sha256]));
  const executions = new Set<string>();
  for (const attempt of record.attempts) {
    const carriesExecution = attempt.started_at !== null &&
      (attempt.evidence.length > 0 ||
        attempt.measurements.some((item) => item.observation.status === "observed"));
    if (!carriesExecution) continue;
    const content = JSON.stringify([
      taskDigests.get(attempt.task_id) ?? `id:${attempt.task_id}`,
      attempt.status, attempt.holdout_exposure,
      [...new Set(attempt.evidence_classes)].sort(),
      [...new Set(attempt.evidence.map((item) => item.sha256))].sort(),
      [...new Set(attempt.native_references.map((item) => JSON.stringify([item.kind, item.artifact.sha256])))].sort(),
      attempt.measurements.map((item) => item.observation.status === "observed"
        ? [item.endpoint_id, "observed", item.observation.value, item.observation.evidence.sha256]
        : [item.endpoint_id, "missing", attemptTextKey(item.observation.reason)])
        .sort((a, b) => compareIds(String(a[0]), String(b[0])) || compareIds(JSON.stringify(a), JSON.stringify(b))),
    ]);
    assert(!executions.has(content), "RESEARCH_DUPLICATE_ATTEMPT", 422);
    executions.add(content);
  }
  const assignments = new Map(record.assignments.map((item) => [item.assignment_id, item]));
  const conditions = new Set(plan.conditions.map((item) => item.condition_id));
  const tasks = new Map(plan.tasks.map((item) => [item.task_id, item]));
  const endpoints = new Map(plan.endpoints.map((item) => [item.endpoint_id, item]));
  for (const assignment of record.assignments) {
    assert(conditions.has(assignment.condition_id), "RESEARCH_ASSIGNMENT_CONDITION", 422);
    // An eligible unit belongs to the eligible cohort the summary
    // counts, so the frozen roster must schedule it at least one
    // attempt: a unit with no attempts is the zero-cohort
    // representation for units screened out as ineligible (or still
    // unclassified), and an eligible unit whose attempt went unused
    // is represented by that attempt as not_started. The manifest
    // freezes attempt_ids, so an eligible unit listing none can
    // never enter the ledger it is counted in.
    assert(assignment.eligibility !== "eligible" || assignment.attempt_ids.length > 0,
      "RESEARCH_ELIGIBLE_ASSIGNMENT_WITHOUT_ATTEMPTS", 422);
  }
  for (const attempt of record.attempts) {
    const assignment = assignments.get(attempt.assignment_id);
    assert(assignment?.attempt_ids.includes(attempt.attempt_id), "RESEARCH_ATTEMPT_ASSIGNMENT", 422);
    assert(tasks.has(attempt.task_id), "RESEARCH_ATTEMPT_TASK", 422);
    assert(sameMembers(attempt.measurements.map((item) => item.endpoint_id), [...endpoints.keys()]),
      "RESEARCH_MEASUREMENT_COVERAGE", 422);
    unique(attempt.evidence_classes, "RESEARCH_DUPLICATE_EVIDENCE_CLASS");
    unique(attempt.evidence.map((item) => JSON.stringify([item.ref, item.sha256, item.version])),
      "RESEARCH_DUPLICATE_EVIDENCE");
    unique(attempt.native_references.map((item) => JSON.stringify(
      [item.kind, item.artifact.ref, item.artifact.sha256, item.artifact.version])),
      "RESEARCH_DUPLICATE_NATIVE_REFERENCE");
    assert(record.evidence_mode === "synthetic"
      ? attempt.evidence_classes.every((item) => item === "synthetic")
      : !attempt.evidence_classes.includes("synthetic"), "RESEARCH_EVIDENCE_MODE_MISMATCH", 422);
    const notStarted = attempt.status === "planned" || attempt.status === "not_started";
    if (notStarted) assert(attempt.started_at === null && attempt.ended_at === null,
      "RESEARCH_UNSTARTED_TIMESTAMPS", 422);
    if (notStarted || attempt.status === "unknown")
      assert(attempt.measurements.every((item) => item.observation.status === "missing"),
        "RESEARCH_UNKNOWN_IS_NOT_OBSERVED", 422);
    if (["completed", "failed", "abandoned"].includes(attempt.status)) {
      assert(attempt.started_at !== null && attempt.ended_at !== null, "RESEARCH_TERMINAL_TIMESTAMPS", 422);
      assert(attempt.evidence_classes.length > 0 && attempt.evidence.length > 0,
        "RESEARCH_TERMINAL_EVIDENCE_MISSING", 422);
    }
    if (record.record_status === "closed")
      assert(attempt.status !== "planned", "RESEARCH_CLOSED_WITH_PLANNED_ATTEMPTS", 422);
    const started = attempt.started_at === null ? null : Date.parse(attempt.started_at);
    const ended = attempt.ended_at === null ? null : Date.parse(attempt.ended_at);
    if (started !== null) assert(started >= registeredAt && started <= recordedAt,
      "RESEARCH_ATTEMPT_OUTSIDE_REGISTRATION", 422);
    if (ended !== null) assert(started !== null && ended >= started && ended <= recordedAt,
      "RESEARCH_ATTEMPT_TIME_ORDER", 422);
  }
  assert(sameMembers(record.resources.coverage.map((item) => item.category), RESEARCH_RESOURCE_CATEGORIES),
    "RESEARCH_RESOURCE_COVERAGE", 422);
  unique(record.resources.entries.map((item) => item.entry_id), "RESEARCH_DUPLICATE_RESOURCE_ENTRY");
  unique(record.resources.entries.map((item) => item.economic_fact_id), "RESEARCH_DUPLICATE_ECONOMIC_FACT");
  // One economic fact listed twice under two minted identities is
  // still one fact: a second receipt for the same cost must not mint
  // a new identity, or the summary sums the same receipt twice into
  // a complete actual total. Fact identity is everything the entry
  // records -- attempt binding, category, scope, the knowledge
  // artifact digest, the usage rows, the money (amount, basis and
  // evidence digest, or the unresolved reason) and the source
  // digest -- with artifact identity by content digest, so an alias
  // reference or version label over the same receipt does not split
  // one fact into two. A genuinely separate receipt, a different
  // amount, or the same receipt split across two attempts stays
  // accepted. Text is compared trimmed, mirroring the schema trim.
  const facts = new Set<string>();
  for (const entry of record.resources.entries) {
    const money = entry.money;
    const fact = JSON.stringify([
      entry.attempt_id, entry.category, entry.scope,
      entry.knowledge_artifact?.sha256 ?? null,
      entry.usage.map((item) => [item.unit, item.amount])
        .sort((a, b) => compareIds(a[0], b[0]) || compareIds(a[1], b[1])),
      money.kind,
      money.kind === "external_cost"
        ? [money.micro_usd, money.basis, money.evidence.sha256]
        : money.kind === "internal_transfer" || money.kind === "subsidy"
          ? [money.micro_usd, money.evidence.sha256]
          : [money.reason.trim()],
      entry.source.sha256,
    ]);
    assert(!facts.has(fact), "RESEARCH_DUPLICATE_ECONOMIC_FACT", 422);
    facts.add(fact);
  }
  for (const entry of record.resources.entries) {
    assert(entry.attempt_id === null || attempts.has(entry.attempt_id), "RESEARCH_RESOURCE_ATTEMPT", 422);
    // Usage is consumption by the bound attempt: an attempt that never
    // started consumed nothing, so usage bound to it would book phantom
    // consumption (and its observed cost) into the complete actual
    // total. Shared or preparatory consumption belongs on a null
    // attempt_id entry; money-only entries (for example a no-show fee)
    // and usage on unknown attempts (dispatch may have happened) stay
    // accepted.
    const boundAttempt = entry.attempt_id === null ? undefined : attempts.get(entry.attempt_id);
    assert(boundAttempt === undefined ||
      !((boundAttempt.status === "planned" || boundAttempt.status === "not_started") && entry.usage.length > 0),
      "RESEARCH_UNSTARTED_RESOURCE_USAGE", 422);
    assert(entry.scope !== "inherited_knowledge_production" ||
      (entry.knowledge_artifact !== null && entry.attempt_id === null), "RESEARCH_INHERITED_COST_BINDING", 422);
    unique(entry.usage.map((item) => item.unit), "RESEARCH_DUPLICATE_USAGE_UNIT");
    const financialAnnotation = entry.money.kind === "internal_transfer" || entry.money.kind === "subsidy";
    if (financialAnnotation)
      assert(entry.usage.length === 0, "RESEARCH_TRANSFER_DUPLICATES_USAGE", 422);
    if (entry.category === "human" && !financialAnnotation) assert(entry.usage.some((item) => item.unit === "human_ms"),
      "RESEARCH_HUMAN_EFFORT_MISSING", 422);
    // The pairing runs both ways: actual human effort belongs in a
    // separate human entry, so human_ms filed under another category
    // would let human coverage declare the effort not applicable
    // while the summary still reports the human_ms consumption.
    assert(entry.category === "human" || !entry.usage.some((item) => item.unit === "human_ms"),
      "RESEARCH_HUMAN_EFFORT_MISFILED", 422);
  }
  for (const coverage of record.resources.coverage) {
    const entries = record.resources.entries.filter((item) => item.category === coverage.category &&
      item.money.kind !== "internal_transfer" && item.money.kind !== "subsidy");
    // An entry records a resource only when it carries usage or an
    // amount: an entry with empty usage and unknown money records
    // neither, so it cannot satisfy "recorded" coverage (unresolved
    // accounting remains unknown).
    const recordedEntries = entries.filter((item) =>
      item.usage.length > 0 || item.money.kind === "external_cost");
    assert(coverage.status !== "recorded" || recordedEntries.length > 0, "RESEARCH_RECORDED_RESOURCE_MISSING", 422);
    assert(coverage.status !== "not_applicable" || entries.length === 0, "RESEARCH_RESOURCE_NOT_APPLICABLE", 422);
    // Presence is not substance: usage and money amounts are canonical
    // non-negative integer strings, so entries whose usage amounts are
    // all zero and whose external amount (if any) is zero record no
    // consumption and no cost. Alone they cannot back "recorded"
    // coverage -- generation entries priced at zero with no usage
    // would otherwise account provider, serving or native generation
    // while the summary reports a complete actual total excluding it.
    // Positive usage beside not_applicable money (honest zero-cost
    // work) and a positive amount without usage rows remain recorded
    // substance, and zero entries under unknown coverage stay
    // accepted with no complete total.
    assert(coverage.status !== "recorded" || entries.some((item) =>
      item.usage.some((usage) => usage.amount !== "0") ||
      (item.money.kind === "external_cost" && item.money.micro_usd !== "0")),
      "RESEARCH_RECORDED_RESOURCE_ZERO", 422);
  }
  if (record.attempts.some((item) => item.evidence_classes.includes("real_provider"))) {
    // Real provider generation cannot be declared away entry by entry:
    // recorded generation coverage needs an external_cost or unknown money
    // entry, not only not_applicable money beside recorded usage, or the
    // summary would report a complete actual total excluding provider cost.
    const generationCoverage = record.resources.coverage.find((item) => item.category === "generation");
    // Inherited knowledge-production cost accounts prior knowledge
    // production, bound to a knowledge artifact and no attempt; it
    // cannot account generation these attempts performed, so only an
    // experiment-scope generation entry carrying external or unknown
    // money accounts it -- otherwise the inherited payment would keep
    // the total looking accounted while the experiment's own
    // generation cost is excluded.
    const generationAccounted = record.resources.entries.some((item) => item.category === "generation" &&
      item.scope === "experiment" &&
      (item.money.kind === "external_cost" || item.money.kind === "unknown"));
    assert(generationCoverage?.status !== "not_applicable" &&
      (generationCoverage?.status !== "recorded" || generationAccounted),
      "RESEARCH_PROVIDER_COST_UNACCOUNTED", 422);
  }
  if (record.attempts.some((item) => item.evidence_classes.includes("production_serving"))) {
    // Production serving is generation performed by the serving path:
    // declaring generation not applicable, at coverage level or entry
    // by entry through not_applicable money beside recorded usage,
    // would report a complete actual total excluding the serving
    // generation the attempts' evidence claims happened. The per-entry
    // money check is deliberately stricter than the real_provider rule
    // above: a serving entry is the generation being served, so its own
    // money must account it, while provider cost is accounted at
    // coverage level against the provider bill. A self-hosted serving
    // setup with no external spend records external_cost 0 or unknown.
    const generationCoverage = record.resources.coverage.find((item) => item.category === "generation");
    // Inherited knowledge-production cost accounts prior knowledge
    // production, bound to a knowledge artifact and no attempt; it
    // cannot account generation these attempts performed, so only an
    // experiment-scope generation entry carrying external or unknown
    // money accounts it -- otherwise the inherited payment would keep
    // the total looking accounted while the experiment's own
    // generation cost is excluded.
    const generationAccounted = record.resources.entries.some((item) => item.category === "generation" &&
      item.scope === "experiment" &&
      (item.money.kind === "external_cost" || item.money.kind === "unknown"));
    assert(generationCoverage?.status !== "not_applicable" &&
      (generationCoverage?.status !== "recorded" || generationAccounted),
      "RESEARCH_SERVING_COST_UNACCOUNTED", 422);
  }
  if (record.attempts.some((item) =>
    item.evidence_classes.includes("real_provider") || item.evidence_classes.includes("production_serving"))) {
    // Real provider and production serving evidence claim generation
    // performed through that path, so a started provider or serving
    // attempt's generation is accounted only by an experiment-scope
    // generation entry bound to it (or shared) that records substance:
    // positive generation-dimension usage, a positive external amount,
    // or unknown money. A zero external amount beside positive usage
    // stays an accounted zero bill, and a dispatched request accounts
    // through its requests usage; but money accounting that records
    // only zero amounts and zero consumption accounts presence without
    // generation, and inherited knowledge-production substance
    // elsewhere in the category cannot carry that attempt, or the
    // summary would report a complete actual total excluding its
    // generation. Attempts with no bound or shared money accounting
    // entry stay with the presence refusals above.
    const generationCoverage = record.resources.coverage.find((item) => item.category === "generation");
    const generationUnits = new Set(["input_tokens", "output_tokens", "cpu_ms", "gpu_ms", "wall_ms", "requests"]);
    const positiveAmount = (amount: string): boolean =>
      /^[0-9]+(?:\.[0-9]+)?$/.test(amount) && /[1-9]/.test(amount);
    const generationEntries = record.resources.entries.filter((item) => item.category === "generation" &&
      item.scope === "experiment" &&
      item.money.kind !== "internal_transfer" && item.money.kind !== "subsidy");
    const recordsMoneyAccounting = (item: (typeof generationEntries)[number]): boolean =>
      item.money.kind === "external_cost" || item.money.kind === "unknown";
    const recordsSubstance = (item: (typeof generationEntries)[number]): boolean =>
      item.usage.some((usage) => generationUnits.has(usage.unit) && positiveAmount(usage.amount)) ||
      (item.money.kind === "external_cost" && positiveAmount(item.money.micro_usd)) ||
      item.money.kind === "unknown";
    const zeroAccounted = (
      evidenceClass: (typeof record.attempts)[number]["evidence_classes"][number],
    ): boolean => record.attempts.some((attempt) =>
      attempt.started_at !== null && attempt.evidence_classes.includes(evidenceClass) &&
      generationEntries.some((item) =>
        (item.attempt_id === null || item.attempt_id === attempt.attempt_id) && recordsMoneyAccounting(item)) &&
      !generationEntries.some((item) =>
        (item.attempt_id === null || item.attempt_id === attempt.attempt_id) && recordsSubstance(item)));
    assert(generationCoverage?.status !== "recorded" || !zeroAccounted("real_provider"),
      "RESEARCH_PROVIDER_COST_UNACCOUNTED", 422);
    assert(generationCoverage?.status !== "recorded" || !zeroAccounted("production_serving"),
      "RESEARCH_SERVING_COST_UNACCOUNTED", 422);
  }

  // Inherited production cost cannot be declared away as a financial
  // annotation either: the reported cost includes production and reuse
  // and the amortization numerator includes recorded production cost,
  // so each inherited artifact needs an inherited entry recording its
  // production cost -- an external cost, unresolved money, or recorded
  // usage with no cash valuation. An artifact whose only inherited
  // entries are transfer or subsidy annotations, or entries recording
  // neither usage nor an amount, would otherwise report a complete
  // actual total and an amortization numerator excluding the very
  // production cost the inherited entries claim to include. Artifact
  // identity is the sha256 content digest, as in the holdout-overlap
  // check; annotations beside an accounted entry stay recordable.
  const inheritedByArtifact = new Map<string, typeof record.resources.entries>();
  for (const entry of record.resources.entries) {
    if (entry.scope !== "inherited_knowledge_production") continue;
    const digest = entry.knowledge_artifact!.sha256;
    inheritedByArtifact.set(digest, [...(inheritedByArtifact.get(digest) ?? []), entry]);
  }
  for (const inherited of inheritedByArtifact.values())
    assert(inherited.some((entry) =>
      entry.money.kind === "external_cost" || entry.money.kind === "unknown" ||
      (entry.money.kind === "not_applicable" && entry.usage.length > 0)),
    "RESEARCH_INHERITED_COST_UNACCOUNTED", 422);
  unique(record.analyses.map((item) => item.endpoint_id), "RESEARCH_DUPLICATE_ANALYSIS");
  if (record.record_status === "closed")
    assert(sameMembers(record.analyses.map((item) => item.endpoint_id), [...endpoints.keys()]),
      "RESEARCH_ANALYSIS_COVERAGE", 422);
  for (const analysis of record.analyses) {
    const endpoint = endpoints.get(analysis.endpoint_id);
    assert(endpoint, "RESEARCH_ANALYSIS_ENDPOINT", 422);
    const represented = [...analysis.included_attempt_ids, ...analysis.excluded_attempts.map((item) => item.attempt_id)];
    assert(sameMembers(represented, [...attempts.keys()]), "RESEARCH_ANALYSIS_DROPPED_ATTEMPT", 422);
    const includedConditions = new Set<string>();
    const includedUnits = new Set<string>();
    for (const attemptId of analysis.included_attempt_ids) {
      const attempt = attempts.get(attemptId)!;
      const assignment = assignments.get(attempt.assignment_id)!;
      assert(assignment.eligibility === "eligible", "RESEARCH_INELIGIBLE_ANALYSIS", 422);
      assert(assignment.condition_id === endpoint.control_condition_id || assignment.condition_id === endpoint.treatment_condition_id,
        "RESEARCH_ANALYSIS_WRONG_COMPARISON", 422);
      assert(attempt.measurements.find((item) => item.endpoint_id === analysis.endpoint_id)?.observation.status === "observed",
        "RESEARCH_MISSING_MEASUREMENT_INCLUDED", 422);
      if (plan.phase === "confirmatory") assert(tasks.get(attempt.task_id)?.split === "heldout" &&
        attempt.holdout_exposure === "unexposed", "RESEARCH_CONFIRMATORY_HOLDOUT_INVALID", 422);
      includedConditions.add(assignment.condition_id);
      includedUnits.add(assignment.unit_id);
    }
    if (analysis.finding === "not_evaluated") {
      assert(analysis.included_attempt_ids.length === 0 && analysis.estimate === null &&
        analysis.uncertainty.kind === "not_estimated" && analysis.evidence === null, "RESEARCH_UNEVALUATED_HAS_RESULT", 422);
    } else {
      assert(analysis.included_attempt_ids.length > 0 && analysis.estimate !== null && analysis.evidence !== null,
        "RESEARCH_RESULT_WITHOUT_OBSERVATIONS", 422);
    }
    if (analysis.finding === "positive" || analysis.finding === "negative") {
      assert(record.record_status === "closed" && includedConditions.has(endpoint.control_condition_id) &&
        includedConditions.has(endpoint.treatment_condition_id), "RESEARCH_COMPARISON_INCOMPLETE", 422);
      assert(analysis.uncertainty.kind === "interval", "RESEARCH_DECISIVE_UNCERTAINTY_MISSING", 422);
      if (plan.sampling.kind === "confirmatory")
        assert(includedUnits.size >= plan.sampling.target_assignment_units,
          "RESEARCH_CONFIRMATORY_SAMPLE_INCOMPLETE", 422);
    }
    if (analysis.uncertainty.kind === "interval")
      assert(analysis.uncertainty.lower <= analysis.uncertainty.upper && analysis.estimate !== null &&
        analysis.uncertainty.lower <= analysis.estimate && analysis.estimate <= analysis.uncertainty.upper,
      "RESEARCH_UNCERTAINTY_INTERVAL", 422);
    if ((analysis.finding === "positive" || analysis.finding === "negative") &&
      analysis.uncertainty.kind === "interval") {
      // A decisive finding is a claim about which side of no effect the
      // comparison landed on, read through the endpoint direction. When
      // the record's own interval lies entirely on the opposite side --
      // a positive finding whose interval never rises above zero under
      // higher_is_better, or never falls below zero under
      // lower_is_better, and the mirror for a negative finding -- the
      // interval contradicts the finding on the record's own terms, and
      // the summary would still report the decisive finding. An interval
      // straddling zero stays accepted: whether it is decisive is the
      // prespecified decision rule's call, and no estimate is recomputed
      // from measurements here.
      const reachesFavorable = endpoint.direction === "higher_is_better"
        ? analysis.uncertainty.upper > 0
        : analysis.uncertainty.lower < 0;
      const reachesUnfavorable = endpoint.direction === "higher_is_better"
        ? analysis.uncertainty.lower < 0
        : analysis.uncertainty.upper > 0;
      assert(analysis.finding === "positive" ? reachesFavorable : reachesUnfavorable,
        "RESEARCH_DECISIVE_FINDING_CONTRADICTED", 422);
    }
  }
  return record;
}

export function summarizeResearchExperiment(value: unknown, options: ResearchRecordValidationOptions = {}) {
  const resolvedOptions = readValidationOptions(options);
  const record = validateResearchExperimentRecord(value, resolvedOptions);
  let observed = 0n, estimated = 0n, transfers = 0n, subsidies = 0n;
  let unknownMoney = 0, estimatedEntries = 0;
  const usage: Record<string, bigint> = {};
  for (const entry of record.resources.entries) {
    for (const item of entry.usage) usage[item.unit] = (usage[item.unit] ?? 0n) + BigInt(item.amount);
    const money = entry.money;
    if (money.kind === "external_cost") {
      if (money.basis === "observed") observed += BigInt(money.micro_usd);
      else { estimated += BigInt(money.micro_usd); estimatedEntries += 1; }
    } else if (money.kind === "internal_transfer") transfers += BigInt(money.micro_usd);
    else if (money.kind === "subsidy") subsidies += BigInt(money.micro_usd);
    else if (money.kind === "unknown") unknownMoney += 1;
  }
  const eligible = record.assignments.filter((item) => item.eligibility === "eligible");
  const eligibleAttempts = eligible.reduce((sum, item) => sum + item.attempt_ids.length, 0);
  const unknownEligibility = record.assignments.filter((item) => item.eligibility === "unknown").length;
  const unknownCategories = record.resources.coverage.filter((item) => item.status === "unknown").map((item) => item.category);
  const completeActual = record.record_status === "closed" && estimatedEntries === 0 && unknownMoney === 0 && unknownCategories.length === 0;
  const statuses = Object.fromEntries(["planned", "not_started", "completed", "failed", "abandoned", "unknown"]
    .map((status) => [status, record.attempts.filter((item) => item.status === status).length]));
  return {
    experiment_id: record.preregistration.experiment_id,
    evidence_mode: record.evidence_mode,
    preregistration_binding: resolvedOptions.expectedPreregistrationHash === undefined
      ? "self_consistent_only" as const : "matched_expected" as const,
    assignment_unit: record.preregistration.assignment.unit,
    eligible_assignment_units: eligible.length,
    unknown_eligibility_units: unknownEligibility,
    attempt_statuses: statuses,
    observed_external_micro_usd_subtotal: observed.toString(),
    estimated_external_micro_usd_subtotal: estimated.toString(),
    estimated_money_entries: estimatedEntries,
    internal_transfer_micro_usd: transfers.toString(),
    subsidy_micro_usd: subsidies.toString(),
    unknown_money_entries: unknownMoney,
    unknown_resource_categories: unknownCategories,
    full_actual_external_micro_usd: completeActual ? observed.toString() : null,
    amortized_actual_per_eligible_scheduled_attempt: completeActual && eligibleAttempts > 0 && unknownEligibility === 0
      ? { numerator_micro_usd: observed.toString(), denominator_attempts: eligibleAttempts }
      : null,
    usage: Object.fromEntries(Object.entries(usage).map(([unit, total]) => [unit, total.toString()])),
    undisclosed_component_revisions: [...record.preregistration.models, ...record.preregistration.tools]
      .filter((item) => item.revision.status === "undisclosed").map((item) => item.id),
    findings: record.analyses.map((item) => ({ endpoint_id: item.endpoint_id, finding: item.finding })),
    authority: "descriptive_only" as const,
  };
}
