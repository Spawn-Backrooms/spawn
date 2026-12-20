import { z } from "zod";
import { hasVisibleLabel } from "./visibleText";
import { workflowTagKey } from "./contentWorkflowSchemas";

export const RESEARCH_EXPERIMENT_LIMITS = Object.freeze({
  recordBytes: 1_048_576,
  conditions: 32,
  tasks: 2_000,
  assignments: 2_000,
  attempts: 4_000,
  resources: 8_000,
  endpoints: 24,
} as const);

export const RESEARCH_CLAIMS = Object.freeze([
  "transfer", "revision", "durability", "autonomy", "sustainability", "participation",
] as const);
export const RESEARCH_CONTROLS = Object.freeze([
  "returning_room", "shared_repository", "parallel_nonsharing", "no_memory",
  "raw_transcript", "ordinary_retrieval", "v0_learner",
] as const);
export const RESEARCH_MATCHING_DIMENSIONS = Object.freeze([
  "model_versions", "tool_versions", "information", "schedule", "total_compute",
  "review_and_selection", "human_help",
] as const);
export const RESEARCH_RESOURCE_CATEGORIES = Object.freeze([
  "generation", "coordination", "review", "retrieval", "proof", "storage", "human", "other",
] as const);
export const RESEARCH_EVIDENCE_CLASSES = Object.freeze([
  "synthetic", "local_chain", "native_execution", "real_provider", "production_serving",
] as const);

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/);
// trim().min(1) alone accepts text made only of blank-rendering fillers
// (zero-width space, braille blank, format controls): a preregistration
// question, rationale, metric or reason that renders as nothing states
// nothing the frozen record can be judged against, so it must contain
// visible text. Same rule the affiliate/creator visible-text guards
// apply; the stored value keeps its existing trim, so joiners inside
// visible text still pass.

const visibleText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      hasVisibleLabel,
      "Must contain visible text",
    );
const text = visibleText(2_000);
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const integer = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const amount = z.string().regex(/^(0|[1-9][0-9]{0,59})$/);
const timestamp = z.iso.datetime();
export const researchArtifactReference = z.object({
  ref: id,
  sha256: digest,
  version: visibleText(200),
}).strict();

const revision = z.discriminatedUnion("status", [
  z.object({ status: z.literal("pinned"), value: text }).strict(),
  z.object({ status: z.literal("undisclosed"), reason: text }).strict(),
]);
const component = z.object({
  id,
  provider: visibleText(200),
  name: visibleText(200),
  revision,
  configuration_sha256: digest,
}).strict();
const condition = z.object({
  condition_id: id,
  description: text,
  intervention: researchArtifactReference,
  model_ids: z.array(id).min(1).max(32),
  tool_ids: z.array(id).max(64),
}).strict();
const endpoint = z.object({
  endpoint_id: id,
  claim: z.enum(RESEARCH_CLAIMS),
  role: z.enum(["primary", "secondary"]),
  metric: text,
  unit: visibleText(100),
  direction: z.enum(["higher_is_better", "lower_is_better"]),
  control_condition_id: id,
  treatment_condition_id: id,
  evaluator: researchArtifactReference,
  decision_rule: researchArtifactReference,
  uncertainty_method: researchArtifactReference,
}).strict();

// One definition per identity, shared by the schema below and the domain
// validator. Display text compares under workflowTagKey, artifacts by content
// digest, so a respelled label or an alias reference is not a second entry.
type ResearchArtifact = z.infer<typeof researchArtifactReference>;

/** Positions whose identity already appeared. */
function repeats(identities: string[]): number[] {
  const seen = new Set<string>();
  return identities.flatMap((identity, i) =>
    seen.has(identity) ? [i] : (seen.add(identity), []));
}

/** One claim measured one way over two conditions. Swapping the arms or the
 * direction, or changing the reporting role, only reframes the same contrast. */
export const researchEndpointIdentity = (item: z.infer<typeof endpoint>): string =>
  JSON.stringify([
    item.claim, workflowTagKey(item.metric), workflowTagKey(item.unit),
    [item.control_condition_id, item.treatment_condition_id].sort(),
    item.evaluator.sha256, item.decision_rule.sha256, item.uncertainty_method.sha256,
  ]);

/** One arm per condition: its pinned intervention and the components it runs. */
export function researchConditionIdentities(plan: {
  models: z.infer<typeof component>[];
  tools: z.infer<typeof component>[];
  conditions: z.infer<typeof condition>[];
}): string[] {
  const keys = (items: z.infer<typeof component>[]) =>
    new Map(items.map((item) => [item.id, JSON.stringify([
      workflowTagKey(item.provider), workflowTagKey(item.name), item.revision.status,
      workflowTagKey(item.revision.status === "pinned" ? item.revision.value : item.revision.reason),
      item.configuration_sha256,
    ])]));
  const models = keys(plan.models), tools = keys(plan.tools);
  const set = (ids: string[], known: Map<string, string>) =>
    [...new Set(ids.map((id) => known.get(id) ?? `id:${id}`))].sort();
  return plan.conditions.map((item) => JSON.stringify([
    item.intervention.sha256, set(item.model_ids, models), set(item.tool_ids, tools),
  ]));
}

/** One receipt for one attempt: what was used and paid, and the source that says
 * so. Crediting it to another artifact does not mint a second receipt. */
export const researchReceiptIdentity = (entry: {
  attempt_id: string | null; category: string; scope: string;
  usage: { unit: string; amount: string }[];
  money: { kind: string; micro_usd?: string; evidence?: ResearchArtifact; reason?: string };
  source: ResearchArtifact;
}): string => JSON.stringify([
  entry.attempt_id, entry.category, entry.scope,
  entry.usage.map((item) => JSON.stringify([item.unit, item.amount])).sort(),
  entry.money.kind, entry.money.micro_usd ?? null, entry.money.evidence?.sha256 ?? null,
  entry.money.reason === undefined ? null : workflowTagKey(entry.money.reason),
  entry.source.sha256,
]);

type ResearchCostEntry = {
  attempt_id: string | null; category: string; scope: string;
  usage: { unit: string; amount: string }[];
  money: { kind: string; micro_usd?: string };
};
const GENERATION_UNITS = ["input_tokens", "output_tokens", "cpu_ms", "gpu_ms", "wall_ms", "requests"];
/** Units that measure a category. The other categories have no unit of their own. */
const DEFINING_UNITS: Record<string, readonly string[] | undefined> = {
  generation: GENERATION_UNITS, human: ["human_ms"], storage: ["storage_byte_seconds"],
};
// The domain checks can also see amounts the schema has not accepted, so a
// zero spelled "00" or "0.0" is still zero.
const positive = (amount: string | undefined): boolean =>
  amount !== undefined && /^[0-9]+(?:\.[0-9]+)?$/.test(amount) && /[1-9]/.test(amount);
const consumed = (entry: ResearchCostEntry, units: readonly string[]): boolean =>
  entry.usage.some((item) => units.includes(item.unit) && positive(item.amount));
const isFinancialAnnotation = (entry: ResearchCostEntry): boolean =>
  entry.money.kind === "internal_transfer" || entry.money.kind === "subsidy";
/** A positive amount paid, or a cost recorded as unresolved. */
const priced = (entry: ResearchCostEntry): boolean =>
  entry.money.kind === "unknown" ||
  (entry.money.kind === "external_cost" && positive(entry.money.micro_usd));

/** Why a coverage declaration disagrees with the quantities recorded, or null.
 * Recorded generation, human effort and storage need their own unit, a positive
 * amount or unresolved money: usage in another category's unit does not measure
 * them. Storage consumed under any category means storage was applicable. */
export function researchCoverageProblem(
  coverage: { category: string; status: string },
  entries: readonly ResearchCostEntry[],
) {
  const units = DEFINING_UNITS[coverage.category];
  if (coverage.status === "recorded" && units !== undefined && !entries.some((entry) =>
    entry.category === coverage.category && !isFinancialAnnotation(entry) &&
    (consumed(entry, units) || priced(entry))))
    return coverage.category === "generation"
      ? "RESEARCH_GENERATION_SUBSTANCE_MISSING" as const
      : "RESEARCH_RECORDED_DIMENSION_MISSING" as const;
  if (coverage.status === "not_applicable" && coverage.category === "storage" &&
    entries.some((entry) => consumed(entry, ["storage_byte_seconds"])))
    return "RESEARCH_STORAGE_COVERAGE_CONTRADICTED" as const;
  return null;
}

/** Whether an attempt claiming this evidence class has no generation cost of its
 * own. Beside recorded generation coverage, each attempt that started, or whose
 * dispatch is unknown, needs an experiment entry bound to it (or shared) with
 * external or unknown money, and positive generation usage, a positive amount or
 * unknown money. Another attempt's entry does not cover it. */
export function researchGenerationUnaccounted(
  record: {
    attempts: { attempt_id: string; status: string; started_at: string | null; evidence_classes: string[] }[];
    resources: { coverage: { category: string; status: string }[]; entries: ResearchCostEntry[] };
  },
  evidenceClass: "real_provider" | "production_serving",
): boolean {
  if (record.resources.coverage.find((item) => item.category === "generation")?.status !== "recorded")
    return false;
  const generation = record.resources.entries.filter((entry) =>
    entry.category === "generation" && entry.scope === "experiment" && !isFinancialAnnotation(entry));
  return record.attempts.some((attempt) => {
    if (!attempt.evidence_classes.includes(evidenceClass) ||
      (attempt.started_at === null && attempt.status !== "unknown")) return false;
    const own = generation.filter((entry) =>
      entry.attempt_id === null || entry.attempt_id === attempt.attempt_id);
    return !own.some((entry) => entry.money.kind === "external_cost" || entry.money.kind === "unknown") ||
      !own.some((entry) => consumed(entry, GENERATION_UNITS) || priced(entry));
  });
}

/** Whether the unit that made an attempt had already met the same heldout
 * content in an attempt declared contaminated. Exposure belongs to the
 * assignment, or to the whole lineage under sharing interference. A
 * contaminated attempt with an unknown outcome and no recorded start may have
 * come first, so it counts; one that starts after this attempt ended does not. */
export function researchHoldoutSeen(record: {
  preregistration: {
    assignment: { sharing_interference: boolean };
    tasks: { task_id: string; artifact: ResearchArtifact }[];
  };
  assignments: { assignment_id: string; lineage_id: string }[];
  attempts: ResearchHoldoutAttempt[];
}): (attempt: ResearchHoldoutAttempt) => boolean {
  const plan = record.preregistration;
  const digests = new Map(plan.tasks.map((item) => [item.task_id, item.artifact.sha256]));
  const lineages = new Map(record.assignments.map((item) => [item.assignment_id, item.lineage_id]));
  const keys = (attempt: ResearchHoldoutAttempt): string[] => {
    const digest = digests.get(attempt.task_id);
    if (digest === undefined) return [];
    const lineage = lineages.get(attempt.assignment_id);
    return [JSON.stringify(["assignment", attempt.assignment_id, digest]),
      ...(plan.assignment.sharing_interference && lineage !== undefined
        ? [JSON.stringify(["lineage", lineage, digest])] : [])];
  };
  const earliest = new Map<string, number>();
  for (const attempt of record.attempts) {
    if (attempt.holdout_exposure !== "contaminated") continue;
    if (attempt.started_at === null && attempt.status !== "unknown") continue;
    const at = attempt.started_at === null ? -Infinity : Date.parse(attempt.started_at);
    for (const key of keys(attempt)) earliest.set(key, Math.min(earliest.get(key) ?? Infinity, at));
  }
  return (attempt) => keys(attempt).some((key) => {
    const at = earliest.get(key);
    return at !== undefined && (at === -Infinity ||
      (attempt.ended_at !== null && at <= Date.parse(attempt.ended_at)));
  });
}
type ResearchHoldoutAttempt = {
  assignment_id: string; task_id: string; status: string; holdout_exposure: string;
  started_at: string | null; ended_at: string | null;
};

export const researchPreregistration = z.object({
  schema_version: z.literal("spawn.research-preregistration.v1"),
  experiment_id: id,
  question: text,
  registered_at: timestamp,
  phase: z.enum(["pilot", "confirmatory"]),
  assignment_manifest_sha256: digest,
  models: z.array(component).min(1).max(32),
  tools: z.array(component).max(64),
  conditions: z.array(condition).min(2).max(RESEARCH_EXPERIMENT_LIMITS.conditions),
  controls: z.array(z.object({
    control: z.enum(RESEARCH_CONTROLS),
    disposition: z.enum(["included", "not_applicable"]),
    condition_ids: z.array(id).max(RESEARCH_EXPERIMENT_LIMITS.conditions),
    rationale: text,
  }).strict()).length(RESEARCH_CONTROLS.length),
  matching: z.array(z.object({
    dimension: z.enum(RESEARCH_MATCHING_DIMENSIONS),
    status: z.enum(["matched", "unmatched", "not_applicable"]),
    basis: researchArtifactReference,
    explanation: text,
  }).strict()).length(RESEARCH_MATCHING_DIMENSIONS.length),
  assignment: z.object({
    unit: z.enum(["room", "lineage", "cohort"]),
    analysis_unit: z.enum(["room", "lineage", "cohort"]),
    sharing_interference: z.boolean(),
    method: z.enum(["randomized", "blocked_randomized", "nonrandom"]),
    procedure: researchArtifactReference,
  }).strict(),
  tasks: z.array(z.object({
    task_id: id,
    split: z.enum(["practice", "heldout"]),
    artifact: researchArtifactReference,
    rights: researchArtifactReference,
  }).strict()).min(1).max(RESEARCH_EXPERIMENT_LIMITS.tasks),
  endpoints: z.array(endpoint).min(1).max(RESEARCH_EXPERIMENT_LIMITS.endpoints),
  sampling: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("pilot"),
      feasibility_rule: researchArtifactReference,
    }).strict(),
    z.object({
      kind: z.literal("confirmatory"),
      pilot_record: researchArtifactReference,
      sample_size_rule: researchArtifactReference,
      target_assignment_units: integer.positive(),
      locked_at: timestamp,
    }).strict(),
  ]),
  analysis_plan: researchArtifactReference,
  missing_outcomes_rule: researchArtifactReference,
})
  .strict()
  .superRefine((value, ctx) => {
    // A preregistration is the frozen roster an experiment is judged
    // against: every id it names must identify one entry. The domain
    // validator in spawn-backend/src/core/research-experiment-record.ts
    // enforces the same RESEARCH_DUPLICATE_* invariants, but a record
    // parsed through this schema alone must not accept them either.
    // controls/matching coverage is checked below instead: a duplicate
    // there is a coverage failure the domain validator reports with its
    // dedicated RESEARCH_CONTROL_COVERAGE / RESEARCH_MATCHING_COVERAGE
    // errors, so the schema tags those issues with the domain codes.
    const checkUnique = <T>(
      items: readonly T[],
      keyOf: (item: T) => string,
      collection: string | readonly (string | number)[],
      field: string | null,
    ) => {
      const seen = new Set<string>();
      for (let i = 0; i < items.length; i++) {
        const key = keyOf(items[i]!);
        if (seen.has(key)) {
          ctx.addIssue({
            code: "custom",
            // A duplicate scalar array value ends at its array index;
            // there is no extra field below it to point at.
            path: [
              ...(Array.isArray(collection) ? collection : [collection]),
              i,
              ...(field === null ? [] : [field]),
            ],
            message: `Duplicate ${field ?? "value"} in ${
              Array.isArray(collection) ? collection.join(".") : collection
            }`,
          });
        }
        seen.add(key);
      }
    };
    checkUnique(value.models, (item) => item.id, "models", "id");
    checkUnique(value.tools, (item) => item.id, "tools", "id");
    checkUnique(
      value.conditions,
      (item) => item.condition_id,
      "conditions",
      "condition_id",
    );
    checkUnique(value.tasks, (item) => item.task_id, "tasks", "task_id");
    checkUnique(
      value.endpoints,
      (item) => item.endpoint_id,
      "endpoints",
      "endpoint_id",
    );
    // Reference lists are rosters too: the domain validator rejects a
    // repeated model/tool/control reference (RESEARCH_DUPLICATE_*_REFERENCE),
    // so the schema alone must not accept one either.
    for (let i = 0; i < value.conditions.length; i++) {
      checkUnique(
        value.conditions[i]!.model_ids,
        (item) => item,
        ["conditions", i, "model_ids"],
        null,
      );
      checkUnique(
        value.conditions[i]!.tool_ids,
        (item) => item,
        ["conditions", i, "tool_ids"],
        null,
      );
    }
    for (let i = 0; i < value.controls.length; i++) {
      checkUnique(
        value.controls[i]!.condition_ids,
        (item) => item,
        ["controls", i, "condition_ids"],
        null,
      );
    }
    // An endpoint is a comparison between two roster conditions: the domain
    // validator rejects a control/treatment pair that names a condition
    // outside the roster or the same condition on both sides
    // (RESEARCH_ENDPOINT_COMPARISON), so the schema alone must not accept
    // a self-comparison or a dangling condition reference either.
    const conditionIds = new Set(
      value.conditions.map((item) => item.condition_id),
    );
    for (let i = 0; i < value.endpoints.length; i++) {
      const endpoint = value.endpoints[i]!;
      if (!conditionIds.has(endpoint.control_condition_id)) {
        ctx.addIssue({
          code: "custom",
          path: ["endpoints", i, "control_condition_id"],
          message: "control_condition_id must reference a condition in conditions",
          params: { research_endpoint_comparison: true },
        });
      }
      if (!conditionIds.has(endpoint.treatment_condition_id)) {
        ctx.addIssue({
          code: "custom",
          path: ["endpoints", i, "treatment_condition_id"],
          message: "treatment_condition_id must reference a condition in conditions",
          params: { research_endpoint_comparison: true },
        });
      } else if (
        endpoint.treatment_condition_id === endpoint.control_condition_id
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["endpoints", i, "treatment_condition_id"],
          message: "treatment_condition_id must differ from control_condition_id",
          params: { research_endpoint_comparison: true },
        });
      }
    }
    // Conditions and controls name roster entries too: the domain
    // validator rejects a condition naming a model/tool outside the
    // roster (RESEARCH_COMPONENT_REFERENCE), a control naming a
    // condition outside the roster (RESEARCH_CONTROL_REFERENCE), and a
    // control whose disposition disagrees with its condition list
    // (RESEARCH_CONTROL_DISPOSITION), so the schema alone must not
    // accept a dangling reference or an included control that controls
    // nothing either. Tag each issue with the domain code so the parse
    // boundary keeps that specific refusal.
    const modelIds = new Set(value.models.map((item) => item.id));
    const toolIds = new Set(value.tools.map((item) => item.id));
    for (let i = 0; i < value.conditions.length; i++) {
      const condition = value.conditions[i]!;
      for (let j = 0; j < condition.model_ids.length; j++) {
        if (!modelIds.has(condition.model_ids[j]!)) {
          ctx.addIssue({
            code: "custom",
            path: ["conditions", i, "model_ids", j],
            message: "model_ids entry must reference a model in models",
            params: { researchCode: "RESEARCH_COMPONENT_REFERENCE" },
          });
        }
      }
      for (let j = 0; j < condition.tool_ids.length; j++) {
        if (!toolIds.has(condition.tool_ids[j]!)) {
          ctx.addIssue({
            code: "custom",
            path: ["conditions", i, "tool_ids", j],
            message: "tool_ids entry must reference a tool in tools",
            params: { researchCode: "RESEARCH_COMPONENT_REFERENCE" },
          });
        }
      }
    }
    for (let i = 0; i < value.controls.length; i++) {
      const control = value.controls[i]!;
      for (let j = 0; j < control.condition_ids.length; j++) {
        if (!conditionIds.has(control.condition_ids[j]!)) {
          ctx.addIssue({
            code: "custom",
            path: ["controls", i, "condition_ids", j],
            message:
              "condition_ids entry must reference a condition in conditions",
            params: { researchCode: "RESEARCH_CONTROL_REFERENCE" },
          });
        }
      }
      if (
        control.disposition === "included"
          ? control.condition_ids.length === 0
          : control.condition_ids.length > 0
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["controls", i, "condition_ids"],
          message:
            "An included control must name its conditions and a not_applicable control must name none",
          params: { researchCode: "RESEARCH_CONTROL_DISPOSITION" },
        });
      }
    }
    // A matching dimension declared "matched" is a promise that every
    // condition runs the same components, and a heldout task must not be
    // the practice task under another id: the domain validator refuses
    // both (RESEARCH_MATCHED_COMPONENTS_DIFFER / RESEARCH_HOLDOUT_OVERLAP),
    // so a preregistration parsed through the schema alone must not
    // accept a matched claim its conditions contradict, or a heldout
    // artifact already exposed as practice. Tag each issue with the
    // domain code so the parse boundary keeps the typed refusal.
    for (const [dimension, field] of [
      ["model_versions", "model_ids"],
      ["tool_versions", "tool_ids"],
    ] as const) {
      if (
        value.matching.find((item) => item.dimension === dimension)
          ?.status !== "matched"
      )
        continue;
      const first = value.conditions[0]![field];
      for (let i = 1; i < value.conditions.length; i++) {
        const ids = value.conditions[i]![field];
        if (ids.length !== first.length || ids.some((id) => !first.includes(id)))
          ctx.addIssue({
            code: "custom",
            path: ["conditions", i, field],
            message: `Conditions must use the same ${field} when ${dimension} is matched`,
            params: { researchCode: "RESEARCH_MATCHED_COMPONENTS_DIFFER" },
          });
      }
    }
    if (
      new Set(value.controls.map((item) => item.control)).size !==
      value.controls.length
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["controls"],
        message: "controls must name each control exactly once",
        params: { researchCode: "RESEARCH_CONTROL_COVERAGE" },
      });
    }
    if (
      new Set(value.matching.map((item) => item.dimension)).size !==
      value.matching.length
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["matching"],
        message: "matching must name each dimension exactly once",
        params: { researchCode: "RESEARCH_MATCHING_COVERAGE" },
      });
    }
    if (value.assignment.unit !== value.assignment.analysis_unit) {
      ctx.addIssue({
        code: "custom",
        path: ["assignment", "analysis_unit"],
        message: "assignment analysis_unit must match assignment unit",
        params: { researchCode: "RESEARCH_ANALYSIS_UNIT_MISMATCH" },
      });
    }
    if (
      value.assignment.sharing_interference &&
      value.assignment.unit === "room"
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["assignment", "unit"],
        message: "Sharing interference requires a cluster assignment unit",
        params: { researchCode: "RESEARCH_SHARING_REQUIRES_CLUSTER" },
      });
    }
    const practiceHashes = new Set(
      value.tasks
        .filter((task) => task.split === "practice")
        .map((task) => task.artifact.sha256),
    );
    for (let i = 0; i < value.tasks.length; i++) {
      const task = value.tasks[i]!;
      if (task.split === "heldout" && practiceHashes.has(task.artifact.sha256))
        ctx.addIssue({
          code: "custom",
          path: ["tasks", i, "artifact", "sha256"],
          message: "Heldout task artifact must not also be a practice task",
          params: { researchCode: "RESEARCH_HOLDOUT_OVERLAP" },
        });
    }
    // An endpoint or condition listed twice under two ids could carry
    // contradictory findings for one contrast, or compare an arm with itself.
    for (const i of repeats(value.endpoints.map(researchEndpointIdentity)))
        ctx.addIssue({
          code: "custom",
          path: ["endpoints", i, "endpoint_id"],
          message: "endpoint duplicates an earlier endpoint definition",
          params: { researchCode: "RESEARCH_DUPLICATE_ENDPOINT" },
        });
    for (const i of repeats(researchConditionIdentities(value)))
        ctx.addIssue({
          code: "custom",
          path: ["conditions", i, "condition_id"],
          message: "condition duplicates an earlier condition definition",
          params: { researchCode: "RESEARCH_DUPLICATE_CONDITION" },
        });
    if (value.phase !== value.sampling.kind) {
      ctx.addIssue({
        code: "custom",
        path: ["sampling", "kind"],
        message: "sampling kind must match phase",
        params: { researchCode: "RESEARCH_PHASE_SAMPLING_MISMATCH" },
      });
    }
    if (value.sampling.kind === "confirmatory") {
      if (
        Date.parse(value.sampling.locked_at) > Date.parse(value.registered_at)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["sampling", "locked_at"],
          message: "Confirmatory sample size must lock by registered_at",
          params: { researchCode: "RESEARCH_SAMPLE_SIZE_NOT_FROZEN" },
        });
      }
      if (!value.tasks.some((item) => item.split === "heldout")) {
        ctx.addIssue({
          code: "custom",
          path: ["tasks"],
          message: "A confirmatory plan must carry a heldout task",
          params: { researchCode: "RESEARCH_HOLDOUT_REQUIRED" },
        });
      }
    }
  });
export type ResearchPreregistration = z.infer<typeof researchPreregistration>;

const assignment = z.object({
  assignment_id: id,
  unit_id: id,
  lineage_id: id,
  condition_id: id,
  eligibility: z.enum(["eligible", "ineligible", "unknown"]),
  eligibility_reason: text,
  attempt_ids: z.array(id).max(RESEARCH_EXPERIMENT_LIMITS.attempts),
}).strict();
// A missing-measurement reason is display text for a recorded
// outcome, so two spellings the shared workflowTagKey fold renders
// as one entry (an internal whitespace run, a tab, an invisible
// format character, a compatibility spelling) name the same
// recorded outcome. The fold preserves case and marks
// superscript/subscript position, so a differently cased or
// differently quantified reason stays a different entry.
// Single-sourced here so the schema and domain execution-identity
// checks cannot drift apart.
export const attemptTextKey = workflowTagKey;

const attempt = z.object({
  attempt_id: id,
  assignment_id: id,
  task_id: id,
  status: z.enum(["planned", "not_started", "completed", "failed", "abandoned", "unknown"]),
  status_reason: text,
  started_at: timestamp.nullable(),
  ended_at: timestamp.nullable(),
  holdout_exposure: z.enum(["unexposed", "contaminated", "unknown"]),
  evidence_classes: z.array(z.enum(RESEARCH_EVIDENCE_CLASSES)).max(RESEARCH_EVIDENCE_CLASSES.length),
  evidence: z.array(researchArtifactReference).max(32),
  native_references: z.array(z.object({
    kind: z.enum(["original_effect", "reservation", "settlement", "receipt"]),
    artifact: researchArtifactReference,
  }).strict()).max(16),
  measurements: z.array(z.object({
    endpoint_id: id,
    observation: z.discriminatedUnion("status", [
      z.object({ status: z.literal("observed"), value: z.number().finite(), evidence: researchArtifactReference }).strict(),
      z.object({ status: z.literal("missing"), reason: text }).strict(),
    ]),
  }).strict()).max(RESEARCH_EXPERIMENT_LIMITS.endpoints),
}).strict().superRefine((attempt, ctx) => {
  // The domain validator pairs attempt status with its timestamps
  // (RESEARCH_UNSTARTED_TIMESTAMPS / RESEARCH_TERMINAL_TIMESTAMPS /
  // RESEARCH_ATTEMPT_TIME_ORDER), so the schema alone must not accept an
  // attempt that ends before it starts, ends without starting, carries
  // timestamps before it starts, or reaches a terminal status without them.
  const notStarted =
    attempt.status === "planned" || attempt.status === "not_started";
  if (notStarted && (attempt.started_at !== null || attempt.ended_at !== null)) {
    ctx.addIssue({
      code: "custom",
      path: [attempt.started_at !== null ? "started_at" : "ended_at"],
      message: "A not-started attempt must not carry timestamps",
      params: { researchCode: "RESEARCH_UNSTARTED_TIMESTAMPS" },
    });
  }
  if (
    (attempt.status === "completed" ||
      attempt.status === "failed" ||
      attempt.status === "abandoned") &&
    (attempt.started_at === null || attempt.ended_at === null)
  ) {
    ctx.addIssue({
      code: "custom",
      path: [attempt.started_at === null ? "started_at" : "ended_at"],
      message: "A terminal attempt must carry started_at and ended_at",
      params: { researchCode: "RESEARCH_TERMINAL_TIMESTAMPS" },
    });
  }
  if (attempt.ended_at !== null && attempt.started_at === null) {
    ctx.addIssue({
      code: "custom",
      path: ["ended_at"],
      message: "ended_at requires started_at",
      params: { researchCode: "RESEARCH_ATTEMPT_TIME_ORDER" },
    });
  } else if (
    attempt.started_at !== null &&
    attempt.ended_at !== null &&
    Date.parse(attempt.ended_at) < Date.parse(attempt.started_at)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["ended_at"],
      message: "ended_at must not precede started_at",
      params: { researchCode: "RESEARCH_ATTEMPT_TIME_ORDER" },
    });
  }
  // One measurement per endpoint: the domain validator requires the
  // measurements to cover each endpoint exactly once
  // (RESEARCH_MEASUREMENT_COVERAGE), but the schema alone accepted a
  // second measurement for one endpoint, which readers using find()
  // silently drop in favour of the first. Tag the issue with the domain
  // code so the record parse boundary keeps that specific refusal.
  // One listing per evidence class: the domain validator refuses a
  // repeated class (RESEARCH_DUPLICATE_EVIDENCE_CLASS), so the schema
  // alone must not accept an attempt listing the same class twice.
  const seenClasses = new Set<string>();
  for (const [i, evidenceClass] of attempt.evidence_classes.entries()) {
    if (seenClasses.has(evidenceClass)) {
      ctx.addIssue({
        code: "custom",
        path: ["evidence_classes", i],
        message: "Duplicate evidence class in evidence_classes",
        params: { researchDuplicateCode: "RESEARCH_DUPLICATE_EVIDENCE_CLASS" },
      });
    }
    seenClasses.add(evidenceClass);
  }
  // One listing per evidence artifact and per native reference: the
  // evidence_classes and measurements lists above refuse a repeated
  // entry, but evidence and native_references accepted the same
  // artifact twice, so one receipt could be counted as two pieces of
  // evidence for the attempt. Tag the issues with the domain codes so
  // the record parse boundary keeps those specific refusals.
  const seenEvidence = new Set<string>();
  for (const [i, evidence] of attempt.evidence.entries()) {
    const key = JSON.stringify([evidence.ref, evidence.sha256, evidence.version]);
    if (seenEvidence.has(key)) {
      ctx.addIssue({
        code: "custom",
        path: ["evidence", i],
        message: "Duplicate evidence artifact in evidence",
        params: { researchDuplicateCode: "RESEARCH_DUPLICATE_EVIDENCE" },
      });
    }
    seenEvidence.add(key);
  }
  const seenNative = new Set<string>();
  for (const [i, reference] of attempt.native_references.entries()) {
    const key = JSON.stringify([
      reference.kind,
      reference.artifact.ref,
      reference.artifact.sha256,
      reference.artifact.version,
    ]);
    if (seenNative.has(key)) {
      ctx.addIssue({
        code: "custom",
        path: ["native_references", i],
        message: "Duplicate native reference in native_references",
        params: { researchDuplicateCode: "RESEARCH_DUPLICATE_NATIVE_REFERENCE" },
      });
    }
    seenNative.add(key);
  }
  const seen = new Set<string>();
  for (const [i, measurement] of attempt.measurements.entries()) {
    if (seen.has(measurement.endpoint_id)) {
      ctx.addIssue({
        code: "custom",
        path: ["measurements", i, "endpoint_id"],
        message: "Duplicate endpoint_id in measurements",
        params: { researchDuplicateCode: "RESEARCH_MEASUREMENT_COVERAGE" },
      });
    }
    seen.add(measurement.endpoint_id);
  }
});

const money = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("external_cost"), micro_usd: amount, basis: z.enum(["observed", "estimated"]), evidence: researchArtifactReference }).strict(),
  z.object({ kind: z.literal("internal_transfer"), micro_usd: amount, evidence: researchArtifactReference }).strict(),
  z.object({ kind: z.literal("subsidy"), micro_usd: amount, evidence: researchArtifactReference }).strict(),
  z.object({ kind: z.literal("unknown"), reason: text }).strict(),
  z.object({ kind: z.literal("not_applicable"), reason: text }).strict(),
]);
const resourceEntry = z.object({
  entry_id: id,
  economic_fact_id: id,
  attempt_id: id.nullable(),
  category: z.enum(RESEARCH_RESOURCE_CATEGORIES),
  scope: z.enum(["experiment", "inherited_knowledge_production"]),
  knowledge_artifact: researchArtifactReference.nullable(),
  usage: z.array(z.object({
    unit: z.enum(["input_tokens", "output_tokens", "cpu_ms", "gpu_ms", "wall_ms", "storage_byte_seconds", "human_ms", "requests"]),
    amount,
  }).strict()).max(8),
  money,
  source: researchArtifactReference,
}).strict().superRefine((entry, ctx) => {
  // One amount per usage unit: the domain validator refuses a repeated
  // unit (RESEARCH_DUPLICATE_USAGE_UNIT), so the schema alone must not
  // accept an entry splitting one unit across two rows, which readers
  // using find() would silently under-count.
  const seen = new Set<string>();
  for (const [i, usage] of entry.usage.entries()) {
    if (seen.has(usage.unit)) {
      ctx.addIssue({
        code: "custom",
        path: ["usage", i, "unit"],
        message: "Duplicate unit in usage",
        params: { researchDuplicateCode: "RESEARCH_DUPLICATE_USAGE_UNIT" },
      });
    }
    seen.add(usage.unit);
  }
});
const analysis = z.object({
  endpoint_id: id,
  finding: z.enum(["positive", "negative", "inconclusive", "not_evaluated"]),
  estimate: z.number().finite().nullable(),
  uncertainty: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("interval"), lower: z.number().finite(), upper: z.number().finite(), level: z.number().gt(0).lt(1) })
      .strict()
      .refine((u) => u.lower <= u.upper, {
        message: "Uncertainty interval lower bound must not exceed upper bound",
        path: ["lower"],
        params: { researchDomainCode: "RESEARCH_UNCERTAINTY_INTERVAL" },
      }),
    z.object({ kind: z.literal("not_estimated"), reason: text }).strict(),
  ]),
  included_attempt_ids: z.array(id).max(RESEARCH_EXPERIMENT_LIMITS.attempts),
  excluded_attempts: z.array(z.object({ attempt_id: id, reason: text }).strict()).max(RESEARCH_EXPERIMENT_LIMITS.attempts),
  evidence: researchArtifactReference.nullable(),
  interpretation: text,
}).strict().superRefine((analysis, ctx) => {
  // Each attempt is represented exactly once: the domain validator
  // requires included + excluded to cover every attempt once
  // (RESEARCH_ANALYSIS_DROPPED_ATTEMPT), but the schema alone accepted an
  // attempt counted twice, or both included and excluded, in one
  // analysis. Tag the issues with the domain code so the record parse
  // boundary keeps that specific refusal.
  const represented = new Set<string>();
  for (const [i, attemptId] of analysis.included_attempt_ids.entries()) {
    if (represented.has(attemptId)) {
      ctx.addIssue({
        code: "custom",
        path: ["included_attempt_ids", i],
        message: "Attempt represented more than once in analysis",
        params: {
          researchDuplicateCode: "RESEARCH_ANALYSIS_DROPPED_ATTEMPT",
        },
      });
    }
    represented.add(attemptId);
  }
  for (const [i, excluded] of analysis.excluded_attempts.entries()) {
    if (represented.has(excluded.attempt_id)) {
      ctx.addIssue({
        code: "custom",
        path: ["excluded_attempts", i, "attempt_id"],
        message: "Attempt represented more than once in analysis",
        params: {
          researchDuplicateCode: "RESEARCH_ANALYSIS_DROPPED_ATTEMPT",
        },
      });
    }
    represented.add(excluded.attempt_id);
  }
  // Mirror the domain validator's analysis result invariants so schema-alone
  // parsing refuses contradictory analyses (unevaluated findings carrying a
  // result, evaluated findings missing observations/estimate/evidence, decisive
  // findings lacking an interval, or intervals that omit the point estimate).
  // Tag each issue with researchDomainCode so validateResearchExperimentRecord
  // preserves its specific domain refusal and ordering.
  if (analysis.finding === "not_evaluated") {
    if (
      analysis.included_attempt_ids.length > 0 ||
      analysis.estimate !== null ||
      analysis.uncertainty.kind !== "not_estimated" ||
      analysis.evidence !== null
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["finding"],
        message:
          "not_evaluated analysis must not carry included attempts, estimate, interval uncertainty, or evidence",
        params: { researchDomainCode: "RESEARCH_UNEVALUATED_HAS_RESULT" },
      });
    }
  } else if (
    analysis.included_attempt_ids.length === 0 ||
    analysis.estimate === null ||
    analysis.evidence === null
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["finding"],
      message:
        "Evaluated analysis requires included attempts, estimate, and evidence",
      params: { researchDomainCode: "RESEARCH_RESULT_WITHOUT_OBSERVATIONS" },
    });
  }
  if (
    (analysis.finding === "positive" || analysis.finding === "negative") &&
    analysis.uncertainty.kind !== "interval"
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["uncertainty"],
      message: "Decisive analysis requires interval uncertainty",
      params: { researchDomainCode: "RESEARCH_DECISIVE_UNCERTAINTY_MISSING" },
    });
  }
  if (
    analysis.uncertainty.kind === "interval" &&
    (analysis.estimate === null ||
      analysis.uncertainty.lower > analysis.estimate ||
      analysis.estimate > analysis.uncertainty.upper)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["uncertainty"],
      message: "Uncertainty interval must contain the point estimate",
      params: { researchDomainCode: "RESEARCH_UNCERTAINTY_INTERVAL" },
    });
  }
});

// Limitations are display text, so two spellings that render as one
// entry are one entry — the shared workflowTagKey fold from
// contentWorkflowSchemas, single-sourced so the two limitation
// rules cannot drift apart.
export const researchExperimentRecord = z.object({
  schema_version: z.literal("spawn.research-experiment.v1"),
  preregistration: researchPreregistration,
  preregistration_sha256: digest,
  recorded_at: timestamp,
  record_status: z.enum(["collecting", "closed"]),
  evidence_mode: z.enum(["synthetic", "observed"]),
  assignments: z.array(assignment).max(RESEARCH_EXPERIMENT_LIMITS.assignments),
  attempts: z.array(attempt).max(RESEARCH_EXPERIMENT_LIMITS.attempts),
  resources: z.object({
    coverage: z.array(z.object({
      category: z.enum(RESEARCH_RESOURCE_CATEGORIES),
      status: z.enum(["recorded", "unknown", "not_applicable"]),
      explanation: text,
    }).strict()).length(RESEARCH_RESOURCE_CATEGORIES.length),
    entries: z.array(resourceEntry).max(RESEARCH_EXPERIMENT_LIMITS.resources),
  }).strict(),
  analyses: z.array(analysis).max(RESEARCH_EXPERIMENT_LIMITS.endpoints),
  limitations: z
    .array(text)
    .min(1)
    .max(64)
    .refine(
      (items) => new Set(items.map(workflowTagKey)).size === items.length,
      {
        message: "Duplicate limitation entry in researchExperimentRecord",
      },
    ),
})
  .strict()
  .superRefine((value, ctx) => {
    // Same schema-alone rule as the preregistration roster above: the
    // domain validator rejects duplicate record ids
    // (RESEARCH_DUPLICATE_ASSIGNMENT / _ASSIGNMENT_UNIT / _ATTEMPT /
    // _RESOURCE_ENTRY / _ECONOMIC_FACT / _ANALYSIS), so a record parsed
    // through this schema alone must not accept them either. A repeated
    // assignment, attempt, resource entry or analysis would otherwise
    // double-count one ledger fact under a single identity.
    // Each duplicate issue carries the domain validator's own refusal
    // code in params, so the parse boundary in
    // spawn-backend/src/core/research-experiment-record.ts can tell a
    // duplicate-only refusal apart from any other schema error and let
    // the domain checks below it report the specific code instead of
    // masking it behind the generic RESEARCH_RECORD_INVALID.
    const checkUnique = <T>(
      items: readonly T[],
      keyOf: (item: T) => string,
      path: readonly (string | number)[],
      field: string,
      researchDuplicateCode: string,
    ) => {
      const seen = new Set<string>();
      for (let i = 0; i < items.length; i++) {
        const key = keyOf(items[i]!);
        if (seen.has(key)) {
          ctx.addIssue({
            code: "custom",
            path: [...path, i, field],
            message: `Duplicate ${field} in ${path.join(".")}`,
            params: { researchDuplicateCode },
          });
        }
        seen.add(key);
      }
    };
    checkUnique(value.assignments, (item) => item.assignment_id, ["assignments"], "assignment_id", "RESEARCH_DUPLICATE_ASSIGNMENT");
    checkUnique(value.assignments, (item) => item.unit_id, ["assignments"], "unit_id", "RESEARCH_DUPLICATE_ASSIGNMENT_UNIT");
    if (value.preregistration.assignment.unit === "lineage") {
      checkUnique(value.assignments, (item) => item.lineage_id, ["assignments"], "lineage_id", "RESEARCH_DUPLICATE_LINEAGE_UNIT");
    }
    checkUnique(value.attempts, (item) => item.attempt_id, ["attempts"], "attempt_id", "RESEARCH_DUPLICATE_ATTEMPT");
    // One execution listed twice under two attempt ids is still one
    // execution: the domain validator refuses a repeated attempt
    // definition (RESEARCH_DUPLICATE_ATTEMPT), so the schema alone
    // must not accept a second listing of the same task, status,
    // evidence and measurements standing as another independent
    // unit. Execution identity is the task, status, holdout
    // exposure, evidence classes, evidence digests, native
    // references and measurements, with artifact identity by
    // content digest. An attempt that has not started records no
    // execution yet and is not compared. Tag the issue with the
    // domain duplicate code so the parse boundary keeps that
    // specific refusal.
    // One execution listed twice under two attempt ids is still one
    // execution when the second listing runs an alias listing of
    // the same heldout content, respells the missing-measurement
    // reason, or lists the same evidence twice: the domain
    // validator refuses the repeated execution
    // (RESEARCH_DUPLICATE_ATTEMPT), so the schema alone must not
    // accept a second listing standing as another independent
    // unit. Task identity is the heldout content digest, evidence
    // classes, evidence, and native references are compared as
    // sets, measurements are ordered by their whole entry, and a
    // missing reason is compared under the attempt text fold. An
    // attempt that has not started records no execution yet and is
    // not compared. An exact re-listing under the same task and
    // labels keeps its own refusal; tag the issue with the domain
    // duplicate code so the parse boundary keeps that specific
    // refusal.
    const taskDigests = new Map(
      value.preregistration.tasks.map((item) => [item.task_id, item.artifact.sha256]),
    );
    const executions = new Set<string>();
    for (let i = 0; i < value.attempts.length; i++) {
      const attempt = value.attempts[i]!;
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
          .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : String(a[0]) > String(b[0]) ? 1 : JSON.stringify(a) < JSON.stringify(b) ? -1 : JSON.stringify(a) > JSON.stringify(b) ? 1 : 0)),
      ]);
      if (executions.has(content)) {
        ctx.addIssue({
          code: "custom",
          path: ["attempts", i, "attempt_id"],
          message: "Duplicate attempt execution in attempts",
          params: { researchDuplicateCode: "RESEARCH_DUPLICATE_ATTEMPT" },
        });
      }
      executions.add(content);
    }
    const assignedAttempts = new Set<string>();
    for (const [assignmentIndex, assignment] of value.assignments.entries()) {
      for (const [attemptIndex, attemptId] of assignment.attempt_ids.entries()) {
        if (assignedAttempts.has(attemptId)) {
          ctx.addIssue({
            code: "custom",
            path: ["assignments", assignmentIndex, "attempt_ids", attemptIndex],
            message: "Attempt assigned more than once in assignments",
            params: { researchDuplicateCode: "RESEARCH_ATTEMPT_ASSIGNED_TWICE" },
          });
        }
        assignedAttempts.add(attemptId);
      }
    }
    checkUnique(value.resources.coverage, (item) => item.category, ["resources", "coverage"], "category", "RESEARCH_RESOURCE_COVERAGE");
    checkUnique(value.resources.entries, (item) => item.entry_id, ["resources", "entries"], "entry_id", "RESEARCH_DUPLICATE_RESOURCE_ENTRY");
    checkUnique(value.resources.entries, (item) => item.economic_fact_id, ["resources", "entries"], "economic_fact_id", "RESEARCH_DUPLICATE_ECONOMIC_FACT");
    for (const i of repeats(value.resources.entries.map(researchReceiptIdentity)))
        ctx.addIssue({
          code: "custom",
          path: ["resources", "entries", i, "economic_fact_id"],
          message: "Duplicate economic fact in resources.entries",
          params: { researchDuplicateCode: "RESEARCH_DUPLICATE_ECONOMIC_FACT" },
        });
    checkUnique(value.analyses, (item) => item.endpoint_id, ["analyses"], "endpoint_id", "RESEARCH_DUPLICATE_ANALYSIS");
    // The record is a ledger against its preregistration roster: the
    // domain validator refuses a record recorded before registration, an
    // assignment naming a condition outside the roster, an eligible
    // assignment scheduling no attempts, an attempt
    // ledger that does not match the assignments, an attempt naming an
    // assignment or task outside the roster, measurements that do not
    // cover every endpoint, evidence that contradicts the evidence mode
    // or a terminal status, an observed measurement on an attempt that
    // never ran, a planned attempt in a closed record, and attempt
    // timestamps outside the registration window. A record parsed
    // through the schema alone must not accept any of those either; each
    // issue is tagged with the domain code so the parse boundary keeps
    // the typed refusal.
    const plan = value.preregistration;
    const registeredAt = Date.parse(plan.registered_at);
    const recordedAt = Date.parse(value.recorded_at);
    if (recordedAt < registeredAt)
      ctx.addIssue({
        code: "custom",
        path: ["recorded_at"],
        message: "recorded_at must not precede preregistration registered_at",
        params: { researchCode: "RESEARCH_RECORD_BEFORE_REGISTRATION" },
      });
    const conditionIds = new Set(plan.conditions.map((item) => item.condition_id));
    const taskIds = new Set(plan.tasks.map((item) => item.task_id));
    const endpointIds = plan.endpoints.map((item) => item.endpoint_id);
    const assignmentsById = new Map(
      value.assignments.map((item) => [item.assignment_id, item] as const),
    );
    const assignedAttemptIds = value.assignments.flatMap((item) => item.attempt_ids);
    const attemptIds = value.attempts.map((item) => item.attempt_id);
    if (
      assignedAttemptIds.length !== attemptIds.length ||
      new Set(assignedAttemptIds).size !== assignedAttemptIds.length ||
      assignedAttemptIds.some((id) => !attemptIds.includes(id))
    )
      ctx.addIssue({
        code: "custom",
        path: ["attempts"],
        message: "Attempts must match the assignments' attempt_ids exactly",
        params: { researchCode: "RESEARCH_ATTEMPT_LEDGER_INCOMPLETE" },
      });
    for (let i = 0; i < value.assignments.length; i++) {
      const assignment = value.assignments[i]!;
      if (!conditionIds.has(assignment.condition_id))
        ctx.addIssue({
          code: "custom",
          path: ["assignments", i, "condition_id"],
          message: "assignment condition_id must reference a preregistration condition",
          params: { researchCode: "RESEARCH_ASSIGNMENT_CONDITION" },
        });
      if (
        assignment.eligibility === "eligible" &&
        assignment.attempt_ids.length === 0
      )
        ctx.addIssue({
          code: "custom",
          path: ["assignments", i, "attempt_ids"],
          message: "An eligible assignment must schedule at least one attempt",
          params: {
            researchCode: "RESEARCH_ELIGIBLE_ASSIGNMENT_WITHOUT_ATTEMPTS",
          },
        });
    }
    for (let i = 0; i < value.attempts.length; i++) {
      const attempt = value.attempts[i]!;
      const assignment = assignmentsById.get(attempt.assignment_id);
      if (!assignment?.attempt_ids.includes(attempt.attempt_id))
        ctx.addIssue({
          code: "custom",
          path: ["attempts", i, "assignment_id"],
          message: "attempt assignment_id must name the assignment listing it",
          params: { researchCode: "RESEARCH_ATTEMPT_ASSIGNMENT" },
        });
      if (!taskIds.has(attempt.task_id))
        ctx.addIssue({
          code: "custom",
          path: ["attempts", i, "task_id"],
          message: "attempt task_id must reference a preregistration task",
          params: { researchCode: "RESEARCH_ATTEMPT_TASK" },
        });
      const measuredIds = attempt.measurements.map((item) => item.endpoint_id);
      if (
        measuredIds.length !== endpointIds.length ||
        new Set(measuredIds).size !== measuredIds.length ||
        measuredIds.some((id) => !endpointIds.includes(id))
      )
        ctx.addIssue({
          code: "custom",
          path: ["attempts", i, "measurements"],
          message: "attempt measurements must cover every endpoint exactly once",
          params: { researchCode: "RESEARCH_MEASUREMENT_COVERAGE" },
        });
      if (
        value.evidence_mode === "synthetic"
          ? attempt.evidence_classes.some((item) => item !== "synthetic")
          : attempt.evidence_classes.includes("synthetic")
      )
        ctx.addIssue({
          code: "custom",
          path: ["attempts", i, "evidence_classes"],
          message: "attempt evidence_classes must match the record evidence_mode",
          params: { researchCode: "RESEARCH_EVIDENCE_MODE_MISMATCH" },
        });
      const notStarted =
        attempt.status === "planned" || attempt.status === "not_started";
      if (
        (notStarted || attempt.status === "unknown") &&
        attempt.measurements.some(
          (item) => item.observation.status === "observed",
        )
      )
        ctx.addIssue({
          code: "custom",
          path: ["attempts", i, "measurements"],
          message: "A not-started or unknown attempt must not carry observed measurements",
          params: { researchCode: "RESEARCH_UNKNOWN_IS_NOT_OBSERVED" },
        });
      if (
        (attempt.status === "completed" ||
          attempt.status === "failed" ||
          attempt.status === "abandoned") &&
        (attempt.evidence_classes.length === 0 || attempt.evidence.length === 0)
      )
        ctx.addIssue({
          code: "custom",
          path: [
            "attempts",
            i,
            attempt.evidence_classes.length === 0 ? "evidence_classes" : "evidence",
          ],
          message: "A terminal attempt must carry evidence classes and evidence",
          params: { researchCode: "RESEARCH_TERMINAL_EVIDENCE_MISSING" },
        });
      if (value.record_status === "closed" && attempt.status === "planned")
        ctx.addIssue({
          code: "custom",
          path: ["attempts", i, "status"],
          message: "A closed record must not carry planned attempts",
          params: { researchCode: "RESEARCH_CLOSED_WITH_PLANNED_ATTEMPTS" },
        });
      if (attempt.started_at !== null) {
        const started = Date.parse(attempt.started_at);
        if (started < registeredAt || started > recordedAt)
          ctx.addIssue({
            code: "custom",
            path: ["attempts", i, "started_at"],
            message: "attempt started_at must lie within the registration window",
            params: { researchCode: "RESEARCH_ATTEMPT_OUTSIDE_REGISTRATION" },
          });
      }
      if (
        attempt.ended_at !== null &&
        Date.parse(attempt.ended_at) > recordedAt
      )
        ctx.addIssue({
          code: "custom",
          path: ["attempts", i, "ended_at"],
          message: "attempt ended_at must not follow recorded_at",
          params: { researchCode: "RESEARCH_ATTEMPT_TIME_ORDER" },
        });
    }
    // Resource accounting is a ledger too: the domain validator refuses
    // an entry naming an attempt outside the record, usage bound to an
    // attempt that never started, inherited-knowledge
    // cost not bound to a knowledge artifact (or bound to an attempt), a
    // transfer/subsidy annotation that also carries usage, human effort
    // with no human_ms usage, human_ms usage filed outside the human
    // category, coverage claiming "recorded" with no
    // recorded entry or only zero-usage, zero-amount entries or
    // "not_applicable" beside entries, and real
    // provider evidence while generation cost is declared
    // not_applicable, at coverage level or entry by entry through
    // not_applicable money beside recorded usage, or, beside
    // recorded zero-amount accounting that names no consumption, or, beside
    // recorded coverage, in experiment scope while inherited
    // knowledge-production cost alone carries generation money --
    // the same scope exclusion for production serving evidence. A
    // record parsed through the schema alone must not
    // accept any of those either; each issue is tagged with the domain
    // code so the parse boundary keeps the typed refusal.
    const attemptIdSet = new Set(attemptIds);
    const attemptStatusById = new Map(
      value.attempts.map((attempt) => [attempt.attempt_id, attempt.status]),
    );
    for (let i = 0; i < value.resources.entries.length; i++) {
      const entry = value.resources.entries[i]!;
      if (entry.attempt_id !== null && !attemptIdSet.has(entry.attempt_id))
        ctx.addIssue({
          code: "custom",
          path: ["resources", "entries", i, "attempt_id"],
          message: "resource entry attempt_id must reference a record attempt",
          params: { researchCode: "RESEARCH_RESOURCE_ATTEMPT" },
        });
      const boundStatus =
        entry.attempt_id === null
          ? undefined
          : attemptStatusById.get(entry.attempt_id);
      if (
        (boundStatus === "planned" || boundStatus === "not_started") &&
        entry.usage.length > 0
      )
        ctx.addIssue({
          code: "custom",
          path: ["resources", "entries", i, "usage"],
          message: "An attempt that never started must not carry resource usage",
          params: { researchCode: "RESEARCH_UNSTARTED_RESOURCE_USAGE" },
        });
      if (
        entry.scope === "inherited_knowledge_production" &&
        (entry.knowledge_artifact === null || entry.attempt_id !== null)
      )
        ctx.addIssue({
          code: "custom",
          path: [
            "resources",
            "entries",
            i,
            entry.knowledge_artifact === null
              ? "knowledge_artifact"
              : "attempt_id",
          ],
          message:
            "Inherited knowledge production must bind a knowledge artifact and no attempt",
          params: { researchCode: "RESEARCH_INHERITED_COST_BINDING" },
        });
      const financialAnnotation =
        entry.money.kind === "internal_transfer" ||
        entry.money.kind === "subsidy";
      if (financialAnnotation && entry.usage.length > 0)
        ctx.addIssue({
          code: "custom",
          path: ["resources", "entries", i, "usage"],
          message: "A transfer or subsidy annotation must not also carry usage",
          params: { researchCode: "RESEARCH_TRANSFER_DUPLICATES_USAGE" },
        });
      if (
        entry.category === "human" &&
        !financialAnnotation &&
        !entry.usage.some((item) => item.unit === "human_ms")
      )
        ctx.addIssue({
          code: "custom",
          path: ["resources", "entries", i, "usage"],
          message: "Human resource entry must carry human_ms usage",
          params: { researchCode: "RESEARCH_HUMAN_EFFORT_MISSING" },
        });
      if (
        entry.category !== "human" &&
        entry.usage.some((item) => item.unit === "human_ms")
      )
        ctx.addIssue({
          code: "custom",
          path: ["resources", "entries", i, "usage"],
          message: "human_ms usage must be filed in a human resource entry",
          params: { researchCode: "RESEARCH_HUMAN_EFFORT_MISFILED" },
        });
    }
    for (let i = 0; i < value.resources.coverage.length; i++) {
      const coverage = value.resources.coverage[i]!;
      const entries = value.resources.entries.filter(
        (entry) =>
          entry.category === coverage.category &&
          entry.money.kind !== "internal_transfer" &&
          entry.money.kind !== "subsidy",
      );
      const recordedEntries = entries.filter(
        (entry) => entry.usage.length > 0 || entry.money.kind === "external_cost",
      );
      if (coverage.status === "recorded" && recordedEntries.length === 0)
        ctx.addIssue({
          code: "custom",
          path: ["resources", "coverage", i, "status"],
          message: "Recorded resource coverage requires a recorded entry",
          params: { researchCode: "RESEARCH_RECORDED_RESOURCE_MISSING" },
        });
      if (coverage.status === "not_applicable" && entries.length > 0)
        ctx.addIssue({
          code: "custom",
          path: ["resources", "coverage", i, "status"],
          message: "Not-applicable resource coverage must not carry entries",
          params: { researchCode: "RESEARCH_RESOURCE_NOT_APPLICABLE" },
        });
      if (
        coverage.status === "recorded" &&
        !entries.some(
          (entry) =>
            entry.usage.some((usage) => usage.amount !== "0") ||
            (entry.money.kind === "external_cost" &&
              entry.money.micro_usd !== "0"),
        )
      )
        ctx.addIssue({
          code: "custom",
          path: ["resources", "coverage", i, "status"],
          message:
            "Recorded resource coverage requires positive usage or a positive amount",
          params: { researchCode: "RESEARCH_RECORDED_RESOURCE_ZERO" },
        });
      const problem = researchCoverageProblem(coverage, value.resources.entries);
      if (problem !== null)
        ctx.addIssue({
          code: "custom",
          path: ["resources", "coverage", i, "status"],
          message: "Resource coverage must match the quantities its entries record",
          params: { researchCode: problem },
        });
    }
    const generationIndex = value.resources.coverage.findIndex(
      (item) => item.category === "generation",
    );
    // Inherited knowledge-production cost cannot account generation
    // these attempts performed, so only an experiment-scope generation
    // entry carrying external or unknown money accounts it.
    const experimentGenerationAccounted = value.resources.entries.some(
      (item) =>
        item.category === "generation" &&
        item.scope === "experiment" &&
        (item.money.kind === "external_cost" || item.money.kind === "unknown"),
    );
    if (
      generationIndex !== -1 &&
      (value.resources.coverage[generationIndex]!.status === "not_applicable" ||
        (value.resources.coverage[generationIndex]!.status === "recorded" &&
          !experimentGenerationAccounted)) &&
      value.attempts.some((item) =>
        item.evidence_classes.includes("real_provider"),
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["resources", "coverage", generationIndex, "status"],
        message:
          "Real provider evidence requires generation cost coverage",
        params: { researchCode: "RESEARCH_PROVIDER_COST_UNACCOUNTED" },
      });
    const servingGenerationAccounted = value.resources.entries.some(
      (item) =>
        item.category === "generation" &&
        item.scope === "experiment" &&
        (item.money.kind === "external_cost" || item.money.kind === "unknown"),
    );
    if (
      generationIndex !== -1 &&
      (value.resources.coverage[generationIndex]!.status === "not_applicable" ||
        (value.resources.coverage[generationIndex]!.status === "recorded" &&
          !servingGenerationAccounted)) &&
      value.attempts.some((item) =>
        item.evidence_classes.includes("production_serving"),
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["resources", "coverage", generationIndex, "status"],
        message:
          "Production serving evidence requires generation cost coverage",
        params: { researchCode: "RESEARCH_SERVING_COST_UNACCOUNTED" },
      });
    for (const [evidenceClass, researchCode] of [
      ["real_provider", "RESEARCH_PROVIDER_COST_UNACCOUNTED"],
      ["production_serving", "RESEARCH_SERVING_COST_UNACCOUNTED"],
    ] as const)
      if (researchGenerationUnaccounted(value, evidenceClass))
        ctx.addIssue({
          code: "custom",
          path: ["resources", "coverage", generationIndex, "status"],
          message: "Each provider or serving attempt needs its own recorded generation cost",
          params: { researchCode },
        });
    // Inherited production cost is part of the reported cost, so the
    // schema alone must not accept an inherited artifact whose only
    // inherited entries are transfer or subsidy annotations, or record
    // neither usage nor an amount: the domain validator refuses that
    // record with RESEARCH_INHERITED_COST_UNACCOUNTED because its
    // complete actual total and amortization numerator would exclude
    // the production cost. An external cost, unresolved money, or
    // recorded usage with no cash valuation accounts for the artifact;
    // annotations beside an accounted entry stay recordable.
    const inheritedByArtifact = new Map<string, number[]>();
    for (let i = 0; i < value.resources.entries.length; i++) {
      const entry = value.resources.entries[i]!;
      if (entry.scope !== "inherited_knowledge_production") continue;
      if (entry.knowledge_artifact === null) continue;
      const digest = entry.knowledge_artifact.sha256;
      inheritedByArtifact.set(digest, [
        ...(inheritedByArtifact.get(digest) ?? []),
        i,
      ]);
    }
    for (const indexes of inheritedByArtifact.values()) {
      const accounted = indexes.some((i) => {
        const entry = value.resources.entries[i]!;
        return (
          entry.money.kind === "external_cost" ||
          entry.money.kind === "unknown" ||
          (entry.money.kind === "not_applicable" && entry.usage.length > 0)
        );
      });
      if (!accounted)
        ctx.addIssue({
          code: "custom",
          path: ["resources", "entries", indexes[0]!, "money"],
          message:
            "Inherited production cost must be recorded as an external cost, unresolved money, or recorded usage",
          params: { researchCode: "RESEARCH_INHERITED_COST_UNACCOUNTED" },
        });
    }
    // An analysis is judged against the preregistration and the attempt
    // ledger: the domain validator refuses a closed record whose
    // analyses do not cover every endpoint, an analysis naming an
    // endpoint outside the roster, included/excluded attempts that do
    // not represent every attempt exactly once, an included attempt that
    // is ineligible, belongs to a condition outside the comparison, has
    // no observed measurement for the endpoint, or (confirmatory) ran a
    // practice task or was exposed to the holdout, a decisive
    // finding without a complete comparison or the frozen sample size,
    // or a decisive finding whose own uncertainty interval lies entirely
    // on the side opposite the claim for the endpoint direction.
    // A record parsed through the schema alone must not accept any of
    // those either; each issue is tagged with the domain code so the
    // parse boundary keeps the typed refusal.
    const endpointsById = new Map(
      plan.endpoints.map((item) => [item.endpoint_id, item] as const),
    );
    const attemptsById = new Map(
      value.attempts.map((item) => [item.attempt_id, item] as const),
    );
    const tasksById = new Map(plan.tasks.map((item) => [item.task_id, item] as const));
    if (
      value.record_status === "closed" &&
      (value.analyses.length !== plan.endpoints.length ||
        value.analyses.some((item) => !endpointsById.has(item.endpoint_id)))
    )
      ctx.addIssue({
        code: "custom",
        path: ["analyses"],
        message: "A closed record must analyse every endpoint exactly once",
        params: { researchCode: "RESEARCH_ANALYSIS_COVERAGE" },
      });
    const holdoutSeen = researchHoldoutSeen(value);
    for (let i = 0; i < value.analyses.length; i++) {
      const analysis = value.analyses[i]!;
      const endpoint = endpointsById.get(analysis.endpoint_id);
      if (!endpoint) {
        ctx.addIssue({
          code: "custom",
          path: ["analyses", i, "endpoint_id"],
          message: "analysis endpoint_id must reference a preregistration endpoint",
          params: { researchCode: "RESEARCH_ANALYSIS_ENDPOINT" },
        });
        continue;
      }
      const represented = [
        ...analysis.included_attempt_ids,
        ...analysis.excluded_attempts.map((item) => item.attempt_id),
      ];
      if (
        represented.length !== value.attempts.length ||
        new Set(represented).size !== represented.length ||
        represented.some((id) => !attemptsById.has(id))
      )
        ctx.addIssue({
          code: "custom",
          path: ["analyses", i, "included_attempt_ids"],
          message: "Analysis must represent every attempt exactly once",
          params: { researchCode: "RESEARCH_ANALYSIS_DROPPED_ATTEMPT" },
        });
      const includedConditions = new Set<string>();
      const includedUnits = new Set<string>();
      for (let j = 0; j < analysis.included_attempt_ids.length; j++) {
        const attempt = attemptsById.get(analysis.included_attempt_ids[j]!);
        if (!attempt) continue;
        const assignment = assignmentsById.get(attempt.assignment_id);
        if (!assignment) continue;
        const path = ["analyses", i, "included_attempt_ids", j];
        if (assignment.eligibility !== "eligible")
          ctx.addIssue({
            code: "custom",
            path,
            message: "Included attempt assignment must be eligible",
            params: { researchCode: "RESEARCH_INELIGIBLE_ANALYSIS" },
          });
        if (
          assignment.condition_id !== endpoint.control_condition_id &&
          assignment.condition_id !== endpoint.treatment_condition_id
        )
          ctx.addIssue({
            code: "custom",
            path,
            message: "Included attempt must belong to a compared condition",
            params: { researchCode: "RESEARCH_ANALYSIS_WRONG_COMPARISON" },
          });
        if (
          attempt.measurements.find(
            (item) => item.endpoint_id === analysis.endpoint_id,
          )?.observation.status !== "observed"
        )
          ctx.addIssue({
            code: "custom",
            path,
            message: "Included attempt must carry an observed measurement",
            params: { researchCode: "RESEARCH_MISSING_MEASUREMENT_INCLUDED" },
          });
        if (
          plan.phase === "confirmatory" &&
          (tasksById.get(attempt.task_id)?.split !== "heldout" ||
            attempt.holdout_exposure !== "unexposed" ||
            holdoutSeen(attempt))
        )
          ctx.addIssue({
            code: "custom",
            path,
            message:
              "Confirmatory analysis must include only unexposed heldout attempts",
            params: { researchCode: "RESEARCH_CONFIRMATORY_HOLDOUT_INVALID" },
          });
        includedConditions.add(assignment.condition_id);
        includedUnits.add(assignment.unit_id);
      }
      if (analysis.finding === "positive" || analysis.finding === "negative") {
        if (
          value.record_status !== "closed" ||
          !includedConditions.has(endpoint.control_condition_id) ||
          !includedConditions.has(endpoint.treatment_condition_id)
        )
          ctx.addIssue({
            code: "custom",
            path: ["analyses", i, "finding"],
            message:
              "A decisive finding requires a closed record comparing both conditions",
            params: { researchCode: "RESEARCH_COMPARISON_INCOMPLETE" },
          });
        if (
          plan.sampling.kind === "confirmatory" &&
          includedUnits.size < plan.sampling.target_assignment_units
        )
          ctx.addIssue({
            code: "custom",
            path: ["analyses", i, "included_attempt_ids"],
            message:
              "A decisive confirmatory finding requires the frozen sample size",
            params: { researchCode: "RESEARCH_CONFIRMATORY_SAMPLE_INCOMPLETE" },
          });
        if (analysis.uncertainty.kind === "interval") {
          // Mirror the domain validator's decisive-finding contradiction
          // refusal: a positive finding requires the interval to reach
          // favorable territory for the endpoint direction, and a
          // negative finding requires it to reach unfavorable territory.
          // An interval straddling zero reaches both and stays accepted.
          const reachesFavorable =
            endpoint.direction === "higher_is_better"
              ? analysis.uncertainty.upper > 0
              : analysis.uncertainty.lower < 0;
          const reachesUnfavorable =
            endpoint.direction === "higher_is_better"
              ? analysis.uncertainty.lower < 0
              : analysis.uncertainty.upper > 0;
          if (
            analysis.finding === "positive"
              ? !reachesFavorable
              : !reachesUnfavorable
          )
            ctx.addIssue({
              code: "custom",
              path: ["analyses", i, "finding"],
              message:
                "A decisive finding must not be contradicted by its own uncertainty interval",
              params: {
                researchCode: "RESEARCH_DECISIVE_FINDING_CONTRADICTED",
              },
            });
        }
      }
    }
  });
export type ResearchExperimentRecord = z.infer<typeof researchExperimentRecord>;
