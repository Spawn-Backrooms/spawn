import * as v from 'valibot';
import {
  backroomManifestSchema,
  DUTY_RECEIPT_VERSION,
  dutyHumanSubmissionSchema,
  DutyRuntimeError,
  hasVisibleDutyText,
  type BackroomArchetype,
  type BackroomDutyReceipt,
  type BackroomManifest,
  type DutyArchetypeProvider,
  type DutyEvidenceKind,
  type DutyExecutionRequest,
  type DutyLifecycleFence,
  type DutyHumanSubmission,
  type DutyStageAttempt,
  type DutyStageExecutionInput,
  type DutyStageExecutionResult,
  type DutyStage,
  type DutyStageReceipt,
  type PendingHumanStage,
} from './duty-contracts.ts';

function isWellFormedUtf16(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

// The budget bounds the encoded output, so charge a string at its JSON
// escaped length, not its raw length: a control character encodes as six
// characters (\u0000), so charging raw length let an escaped payload
// materialize roughly six times the budget. Count without materializing
// the escaped form first. Same accounting as contracts.ts canonicalJson.
function jsonStringLength(value: string): number {
  let length = 2; // the surrounding quotes
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code === 0x22 || code === 0x5c || code === 0x08 || code === 0x09 ||
        code === 0x0a || code === 0x0c || code === 0x0d) length += 2;
    else if (code < 0x20) length += 6;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) { length += 2; i++; }
      else length += 6; // a lone surrogate encodes as \udXXX
    } else if (code >= 0xdc00 && code <= 0xdfff) length += 6;
    else length += 1;
  }
  return length;
}

function canonicalJson(value: unknown): string {
  // Depth alone does not bound expansion: a shared-object DAG (the same
  // child referenced from both keys, ~17 levels deep) or an array
  // repeating one long string expands to millions of output characters
  // from a tiny in-memory graph, and the receipt digest then encodes the
  // whole expansion. Charge every visited node plus every string/key
  // character against one budget well above the largest legitimate input
  // (a published manifest canonicalizes to under 4k characters) and fail
  // closed before materializing the expansion, like the sibling
  // canonical encoders in contracts.ts and monid-http-adapter.ts.
  let budget = 1_000_000;
  const charge = (units: number): void => {
    budget -= units;
    if (budget < 0) {
      throw new DutyRuntimeError('DUTY_JSON_TOO_LARGE', 422);
    }
  };
  const encode = (input: unknown, depth: number): string => {
    if (depth > 32) {
      throw new DutyRuntimeError('DUTY_JSON_DEPTH_EXCEEDED', 422);
    }
    charge(1);
    if (typeof input === 'string') charge(jsonStringLength(input));
    else if (input === null || typeof input === 'boolean' || typeof input === 'number') {
      charge(JSON.stringify(input).length);
    }
    if (input === null || typeof input === 'string' || typeof input === 'boolean') {
      return JSON.stringify(input);
    }
    if (typeof input === 'number') {
      if (!Number.isFinite(input)) {
        throw new DutyRuntimeError('DUTY_JSON_NUMBER_INVALID', 422);
      }
      return JSON.stringify(input);
    }
    if (Array.isArray(input)) {
      return `[${input.map((item) => encode(item, depth + 1)).join(',')}]`;
    }
    if (typeof input === 'object') {
      const entries = Object.entries(input as Record<string, unknown>)
        .filter(([, entryValue]) => entryValue !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      return `{${entries
        .map(([key, entryValue]) => {
          charge(jsonStringLength(key) + 1);
          return `${JSON.stringify(key)}:${encode(entryValue, depth + 1)}`;
        })
        .join(',')}}`;
    }
    throw new DutyRuntimeError('DUTY_JSON_TYPE_INVALID', 422);
  };
  return encode(value, 0);
}

function defaultEvidenceForArchetype(archetype: BackroomArchetype): DutyEvidenceKind {
  switch (archetype) {
    case 'art':
      return 'image';
    case 'video':
      return 'video';
    case 'coding':
      return 'record';
    case 'research':
    case 'live_avatar':
      return 'text';
  }
}

async function sha256Hex(value: unknown): Promise<string> {
  const encoded = canonicalJson(value);
  if (!isWellFormedUtf16(encoded)) {
    throw new DutyRuntimeError('DUTY_HASH_TEXT_INVALID', 422);
  }
  const bytes = new TextEncoder().encode(encoded);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function verifyManifestDigest(manifest: BackroomManifest): Promise<string> {
  const { manifest_sha256, ...unsigned } = manifest;
  const computed = await sha256Hex(unsigned);
  if (computed !== manifest_sha256) {
    throw new DutyRuntimeError('MANIFEST_DIGEST_MISMATCH', 422);
  }
  return computed;
}

export function resolveEffectiveStages(manifest: BackroomManifest): DutyStage[] {
  if (manifest.native_stages.length > 0) {
    // A copy, not the manifest's own list: mutating the resolved stages
    // must not rewrite the digest-checked manifest they came from.
    return structuredClone(manifest.native_stages);
  }
  return [
    {
      id: 'custodian-duty',
      contributor: 'agent',
      evidence: defaultEvidenceForArchetype(manifest.archetype),
      roleId: 'custodian',
      roleName: manifest.custodian.name,
      action: manifest.custodian.duties.join(' '),
    },
  ];
}

function selectVisiblePriorReceipts(
  stage: DutyStage,
  completed: readonly DutyStageReceipt[],
): DutyStageReceipt[] {
  if (stage.inputStepIds === undefined) {
    return completed.length > 0 ? [completed[completed.length - 1]] : [];
  }
  if (stage.inputStepIds.length === 0) {
    return [];
  }
  const allowed = new Set(stage.inputStepIds);
  return completed.filter((receipt) => allowed.has(receipt.stage_id));
}

// selectVisiblePriorReceipts only filters the receipts that already exist,
// so a stage whose declared inputStepIds name a missing, later, or repeated
// stage (or itself) would silently run without that input and could still
// complete and verify. A duplicated stage id is the same defect from the
// other side: receipts and journal entries are keyed by stage id, so the
// second stage would be indistinguishable from the first. Refuse a stage
// graph that is not a sequence of distinct stages each naming only distinct
// earlier stages, before the lifecycle fence or any provider effect.
function validateStageGraph(stages: readonly DutyStage[]): void {
  const earlier = new Set<string>();
  for (const stage of stages) {
    if (earlier.has(stage.id)) {
      throw new DutyRuntimeError('DUTY_STAGE_GRAPH_INVALID', 422);
    }
    const inputs = stage.inputStepIds ?? [];
    if (
      new Set(inputs).size !== inputs.length ||
      inputs.some((inputId) => !earlier.has(inputId))
    ) {
      throw new DutyRuntimeError('DUTY_STAGE_GRAPH_INVALID', 422);
    }
    earlier.add(stage.id);
  }
}

// Verification passes only when every required stage has a passing receipt,
// so a predicate requiring no stage, a stage the manifest does not declare,
// or one stage twice can never verify: the duty would run every provider
// stage and still report failed. Refuse that predicate with the stage graph,
// before the lifecycle fence or any provider effect. A manifest with no
// native stages is exempt: its predicate carries no required ids and
// verification falls back to the custodian stage instead.
function validateRequiredStages(
  manifest: BackroomManifest,
  requiredStageIds: readonly string[],
): void {
  if (manifest.native_stages.length === 0) return;
  const stageIds = new Set(manifest.native_stages.map((stage) => stage.id));
  if (
    requiredStageIds.length === 0 ||
    new Set(requiredStageIds).size !== requiredStageIds.length ||
    requiredStageIds.some((stageId) => !stageIds.has(stageId))
  ) {
    throw new DutyRuntimeError('DUTY_STAGE_GRAPH_INVALID', 422);
  }
}

function validateNonEmptyInput(value: string): string {
  // \S alone admits a brief, materials note or request id made only of
  // blank-rendering characters (zero-width/format controls, the braille
  // blank, lone combining marks): trim() keeps them, so the provider would
  // execute a duty whose brief displays as nothing. Require visible text,
  // the same blank-rendering set work-preference.ts applies; visible text
  // containing such characters (ZWJ emoji, marks on a base) still passes.
  if (typeof value !== 'string' || !hasVisibleDutyText(value)) {
    throw new DutyRuntimeError('DUTY_INPUT_INVALID', 422);
  }
  return value.trim();
}

type DutyStageWork =
  | { kind: 'submit'; submission: DutyHumanSubmission }
  | { kind: 'issue' | 'reconcile'; attempt: DutyStageAttempt };

export interface DutyStageJournal {
  acquire(
    stage: DutyStage,
  ): { kind: 'completed'; receipt: DutyStageReceipt } | { kind: 'wait' } | DutyStageWork;
  commit(stage: DutyStage, work: DutyStageWork, receipt: DutyStageReceipt): void;
}

export interface ExecuteBackroomDutyOptions {
  lifecycleFence: DutyLifecycleFence;
  provider?: DutyArchetypeProvider;
  journal?: DutyStageJournal;
}

export function requiresHumanEvidence(stage: DutyStage): boolean {
  return stage.contributor === 'human' || stage.manualEvidence !== undefined;
}

function invalidSubmission(): never {
  throw new DutyRuntimeError('HUMAN_SUBMISSION_INVALID', 422);
}

async function manualReceipt(
  stage: DutyStage,
  roomId: string,
  inputStageIds: string[],
  raw: DutyHumanSubmission,
): Promise<DutyStageReceipt> {
  const parsed = v.safeParse(dutyHumanSubmissionSchema, raw);
  if (!parsed.success) invalidSubmission();
  const submission = parsed.output;
  if (
    submission.stage_id !== stage.id ||
    submission.evidence_kind !== (stage.manualEvidence ?? stage.evidence) ||
    !submission.artifact_ref ||
    !Number.isFinite(Date.parse(submission.submitted_at))
  )
    invalidSubmission();

  const output = {
    content: submission.content,
    submitted_at: submission.submitted_at,
    artifact_ref: submission.artifact_ref,
    input_stage_ids: inputStageIds,
  };
  const evidence = {
    stage_id: stage.id,
    contributor: 'human' as const,
    role_id: stage.roleId,
    evidence_kind: submission.evidence_kind,
    submitted_by: submission.submitted_by,
    output,
  };
  return {
    ...evidence,
    role_name: stage.roleName,
    input_stage_ids: inputStageIds,
    summary: humanSummary(roomId, stage.id, submission.content),
    artifact_sha256: await sha256Hex(evidence),
    checks_passed: true,
  };
}

async function agentReceipt(
  stage: DutyStage,
  inputStageIds: string[],
  result: DutyStageExecutionResult,
): Promise<DutyStageReceipt> {
  if (
    !result ||
    typeof result.checks_passed !== 'boolean' ||
    result.evidence_kind !== stage.evidence ||
    typeof result.summary !== 'string' ||
    !hasVisibleDutyText(result.summary) ||
    !result.output ||
    typeof result.output !== 'object' ||
    Array.isArray(result.output)
  )
    throw new DutyRuntimeError('DUTY_STAGE_RESULT_INVALID', 422);
  const output: Record<string, unknown> = JSON.parse(canonicalJson(result.output));
  if (result.checks_passed && Object.keys(output).length === 0) {
    throw new DutyRuntimeError('DUTY_STAGE_RESULT_INVALID', 422);
  }
  const evidence = {
    stage_id: stage.id,
    contributor: 'agent' as const,
    role_id: stage.roleId,
    evidence_kind: result.evidence_kind,
    summary: result.summary,
    output,
  };
  const checksPassed = result.checks_passed;
  return {
    ...evidence,
    role_name: stage.roleName,
    input_stage_ids: inputStageIds,
    artifact_sha256: await sha256Hex(evidence),
    checks_passed: checksPassed,
  };
}

function humanSummary(roomId: string, stageId: string, content: string): string {
  // slice() counts UTF-16 code units, so an astral character straddling
  // the 120-unit summary cap would leave a lone high surrogate in the
  // receipt summary: not well-formed UTF-16, and a UTF-8 round trip
  // rewrites it to U+FFFD. Drop the split character whole; the full
  // content stays in the evidence output and its digest stays unchanged.
  const truncated = content.slice(0, 120);
  const summaryText = /[\uD800-\uDBFF]$/.test(truncated)
    ? truncated.slice(0, -1)
    : truncated;
  return `[human] ${roomId}/${stageId}: ${summaryText}`;
}

function plainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function exactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value).sort();
  return actual.length === keys.length &&
    actual.every((key, index) => key === [...keys].sort()[index]);
}

/**
 * A retained journal receipt is recovered work, not new authority: it must
 * still be the receipt manualReceipt/agentReceipt would have minted for this
 * stage. Binding fields alone let a corrupt row keep checks_passed while
 * replacing the output, summary or artifact digest, and verification then
 * completes on evidence that was never produced. Recompute the evidence
 * digest from the receipt's own fields and refuse any mismatch.
 */
async function retainedReceiptValid(
  stage: DutyStage,
  roomId: string,
  inputStageIds: string[],
  manual: boolean,
  receipt: DutyStageReceipt,
): Promise<boolean> {
  try {
    if (!plainRecord(receipt) || !plainRecord(receipt.output)) return false;
    const baseKeys = [
      'stage_id', 'contributor', 'role_id', 'role_name', 'evidence_kind',
      'input_stage_ids', 'summary', 'output', 'artifact_sha256', 'checks_passed',
    ];
    if (!exactKeys(receipt, manual ? [...baseKeys, 'submitted_by'] : baseKeys)) return false;
    if (
      receipt.stage_id !== stage.id ||
      receipt.role_id !== stage.roleId ||
      receipt.role_name !== stage.roleName ||
      receipt.contributor !== (manual ? 'human' : 'agent') ||
      receipt.evidence_kind !== (stage.manualEvidence ?? stage.evidence) ||
      canonicalJson(receipt.input_stage_ids) !== canonicalJson(inputStageIds) ||
      typeof receipt.summary !== 'string' ||
      !(manual ? receipt.summary.trim() : hasVisibleDutyText(receipt.summary)) ||
      typeof receipt.checks_passed !== 'boolean' ||
      typeof receipt.artifact_sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(receipt.artifact_sha256)
    ) return false;
    let evidence: Record<string, unknown>;
    if (manual) {
      const output = receipt.output;
      if (
        receipt.checks_passed !== true ||
        typeof receipt.submitted_by !== 'string' || !/\S/.test(receipt.submitted_by) ||
        !exactKeys(output, ['content', 'submitted_at', 'artifact_ref', 'input_stage_ids']) ||
        typeof output.content !== 'string' || !/\S/.test(output.content) ||
        typeof output.artifact_ref !== 'string' || !/\S/.test(output.artifact_ref) ||
        typeof output.submitted_at !== 'string' ||
        !Number.isFinite(Date.parse(output.submitted_at)) ||
        canonicalJson(output.input_stage_ids) !== canonicalJson(inputStageIds) ||
        receipt.summary !== humanSummary(roomId, stage.id, output.content)
      ) return false;
      evidence = {
        stage_id: receipt.stage_id,
        contributor: 'human',
        role_id: receipt.role_id,
        evidence_kind: receipt.evidence_kind,
        submitted_by: receipt.submitted_by,
        output,
      };
    } else {
      if (receipt.checks_passed && Object.keys(receipt.output).length === 0) return false;
      evidence = {
        stage_id: receipt.stage_id,
        contributor: 'agent',
        role_id: receipt.role_id,
        evidence_kind: receipt.evidence_kind,
        summary: receipt.summary,
        output: receipt.output,
      };
    }
    return receipt.artifact_sha256 === await sha256Hex(evidence);
  } catch {
    return false;
  }
}

/**
 * A retained journal attempt is recovered authority, like a retained receipt:
 * it must still name this request, runtime room and lease generation before
 * the provider executes or reconciles under its idempotency key. The branch
 * below only distinguishes completed/wait/submit/reconcile, so an attempt
 * minted for another request (or an unknown work kind, which falls through
 * to a fresh issue) would otherwise run and commit under the wrong binding.
 */
function validateJournalAttempt(
  work: DutyStageWork | undefined,
  requestId: string,
  runtimeRoomId: string,
  leaseGeneration: number,
): void {
  if (!work) return;
  const kind = (work as { kind?: unknown }).kind;
  if (kind !== 'completed' && kind !== 'wait' && kind !== 'submit' &&
    kind !== 'issue' && kind !== 'reconcile') {
    throw new DutyRuntimeError('DUTY_STAGE_BINDING_CHANGED');
  }
  if (kind !== 'issue' && kind !== 'reconcile') return;
  const attempt = (work as { attempt?: unknown }).attempt as
    Partial<DutyStageAttempt> | undefined;
  if (
    !attempt || typeof attempt !== 'object' || Array.isArray(attempt) ||
    typeof attempt.attempt_id !== 'string' || !attempt.attempt_id.trim() ||
    typeof attempt.idempotency_key !== 'string' || !attempt.idempotency_key.trim() ||
    attempt.request_id !== requestId ||
    attempt.runtime_room_id !== runtimeRoomId ||
    attempt.lease_generation !== leaseGeneration
  ) {
    throw new DutyRuntimeError('DUTY_STAGE_BINDING_CHANGED');
  }
}

export async function executeBackroomDuty(
  rawManifest: BackroomManifest,
  request: DutyExecutionRequest,
  options: ExecuteBackroomDutyOptions,
): Promise<BackroomDutyReceipt> {
  const manifest = v.parse(backroomManifestSchema, rawManifest);
  if (request.room_id !== manifest.room_id) {
    throw new DutyRuntimeError('DUTY_ROOM_MISMATCH', 409);
  }
  if (request.trigger === 'owner_resume' || Object.keys(request.human_submissions ?? {}).length) {
    throw new DutyRuntimeError('DUTY_RESUME_REQUIRED', 409);
  }

  if (!['authorized_request', 'commission'].includes(request.trigger) || manifest.automatic_runs !== false) {
    throw new DutyRuntimeError('AUTOMATIC_RUNS_DISABLED', 409);
  }

  const requestId = validateNonEmptyInput(request.request_id);
  const brief = validateNonEmptyInput(request.brief);
  const materials = validateNonEmptyInput(request.materials_and_permissions);

  const service =
    request.service_id === undefined
      ? manifest.services[0]
      : manifest.services.find((candidate) => candidate.service_id === request.service_id);
  if (!service) {
    throw new DutyRuntimeError('DUTY_SERVICE_NOT_FOUND', 404);
  }

  const runtimeRoomId = request.runtime_room_id ?? manifest.native_target_room_id ?? manifest.room_id;
  const provider = options.provider;
  const expectedLease = request.expected_lease_generation;
  await verifyManifestDigest(manifest);
  const stages = resolveEffectiveStages(manifest);
  validateStageGraph(stages);
  validateRequiredStages(manifest, service.verification_predicate.required_stage_ids);
  const initialLease = await options.lifecycleFence.assertRunning(runtimeRoomId, expectedLease);

  const stageReceipts: DutyStageReceipt[] = [];
  let pendingHumanStage: PendingHumanStage | null = null;
  let activeLease = initialLease;

  for (const stage of stages) {
    activeLease = await options.lifecycleFence.assertRunning(runtimeRoomId, activeLease);
    const visiblePrior = selectVisiblePriorReceipts(stage, stageReceipts);
    const inputStageIds = visiblePrior.map((item) => item.stage_id);
    const manual = requiresHumanEvidence(stage);
    const work = options.journal?.acquire(stage);
    validateJournalAttempt(work, requestId, runtimeRoomId, activeLease);
    let receipt: DutyStageReceipt;

    if (work?.kind === 'completed') {
      receipt = work.receipt;
      if (!await retainedReceiptValid(stage, manifest.room_id, inputStageIds, manual, receipt))
        throw new DutyRuntimeError('DUTY_STAGE_BINDING_CHANGED');
    } else if (manual && (!work || work.kind === 'wait')) {
      pendingHumanStage = {
        stage_id: stage.id,
        role_id: stage.roleId,
        role_name: stage.roleName,
        action: stage.action,
        evidence_kind: stage.manualEvidence ?? stage.evidence,
        input_stage_ids: inputStageIds,
      };
      break;
    } else {
      if (work?.kind === 'wait' || manual !== (work?.kind === 'submit')) {
        throw new DutyRuntimeError('DUTY_STAGE_BINDING_CHANGED');
      }
      if (work?.kind === 'submit') {
        receipt = await manualReceipt(stage, manifest.room_id, inputStageIds, work.submission);
      } else {
        if (!provider) throw new DutyRuntimeError('DUTY_PROVIDER_UNAVAILABLE', 503);
        if (!work) throw new DutyRuntimeError('DUTY_JOURNAL_REQUIRED');
        const input: DutyStageExecutionInput = structuredClone({
          manifest,
          service,
          stage,
          brief,
          materials_and_permissions: materials,
          visible_prior_receipts: visiblePrior,
          declared_capabilities: manifest.declared_capabilities,
          attempt: work.attempt,
        });
        const result =
          work.kind === 'reconcile'
            ? await provider.reconcileStage?.(input)
            : await provider.executeStage(input);
        if (result == null) throw new DutyRuntimeError('DUTY_STAGE_UNRESOLVED');
        receipt = await agentReceipt(stage, inputStageIds, result);
      }
      activeLease = await options.lifecycleFence.assertRunning(runtimeRoomId, activeLease);
      if (work) options.journal?.commit(stage, work, receipt);
    }
    stageReceipts.push(receipt);
    if (!receipt.checks_passed) break;
  }

  const receiptByStage = new Map(stageReceipts.map((r) => [r.stage_id, r]));
  const requiredStages =
    manifest.native_stages.length > 0
      ? service.verification_predicate.required_stage_ids
      : ['custodian-duty'];
  const verificationPassed =
    pendingHumanStage === null &&
    requiredStages.length > 0 &&
    requiredStages.every((id) => receiptByStage.get(id)?.checks_passed === true) &&
    stageReceipts.every((r) => r.checks_passed === true);

  const status: BackroomDutyReceipt['status'] = pendingHumanStage
    ? 'awaiting_human'
    : verificationPassed
      ? 'completed'
      : 'failed';
  const artifact_digest_sha256 = await sha256Hex(
    stageReceipts.map((r) => ({ stage_id: r.stage_id, artifact_sha256: r.artifact_sha256 })),
  );

  const unsignedReceipt = {
    schema_version: DUTY_RECEIPT_VERSION,
    request_id: requestId,
    room_id: manifest.room_id,
    runtime_room_id: runtimeRoomId,
    site: manifest.site,
    campus_id: manifest.campus_id,
    archetype: manifest.archetype,
    service_id: service.service_id,
    manifest_sha256: manifest.manifest_sha256,
    lease_generation: activeLease,
    status,
    custodian_name: manifest.custodian.name,
    stage_receipts: stageReceipts,
    pending_human_stage: pendingHumanStage,
    verification_passed: verificationPassed,
    acceptance: service.verification_predicate.acceptance,
    artifact_digest_sha256,
  };

  const receipt_sha256 = await sha256Hex(unsignedReceipt);
  await options.lifecycleFence.assertRunning(runtimeRoomId, activeLease);
  return { ...unsignedReceipt, receipt_sha256 };
}
