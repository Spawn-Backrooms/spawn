import * as v from 'valibot';
import type { MonidEffectClass, MonidQualifiedRoute } from './monid-contracts.ts';
import {
  MONID_ADAPTER_REVISION,
  MonidAdapterError,
  canonicalJson,
  isValidMonidEndpointPath,
  monidHttpMethodSchema,
  monidPriceInterpretationSchema,
  sha256Digest,
  type MonidInspectedEndpoint,
  type MonidPriceInterpretation,
} from './monid-http-adapter.ts';

/**
 * Qualified endpoint registry (Monid program M02, Spawn issue #1123).
 *
 * A record pins what SPAWN can actually know about a hosted endpoint at
 * qualification time: the local adapter revision, the inspected time, the
 * inspected metadata digest and the input-schema digest. It does NOT pin the
 * remote hosted revision — Monid has no revision pinning — so drift is
 * detected by re-inspection, and a drifted record invalidates fresh
 * admission until the new revision is assessed and re-qualified.
 *
 * Rules, fail closed:
 * - Only a qualified record admits a fresh proposal; an invalidated or
 *   retired record rejects it.
 * - In-flight requests keep the metadata snapshot they were admitted with
 *   and expose `unpinnedUpstreamChangeRisk` when drift appears afterwards.
 * - Routes requiring stronger remote immutability stay unavailable until
 *   that guarantee is qualified (recorded explicitly, never assumed).
 * - Qualification needs an independent reviewer: the adapter cannot
 *   qualify its own work.
 */

export const MONID_ENDPOINT_RECORD_VERSION = 'spawn.monid-endpoint-record.v1' as const;
export const MONID_QUALIFICATION_VERSION = 'spawn.monid-qualification.v1' as const;

const identifier = v.pipe(v.string(), v.regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/));
const digest = v.pipe(v.string(), v.regex(/^sha256:[a-f0-9]{64}$/));
const moneyMinor = v.pipe(v.string(), v.regex(/^(0|[1-9][0-9]{0,15})$/));
const shortText = (max: number) => v.pipe(v.string(), v.minLength(1), v.maxLength(max));
const longText = (max: number) => v.pipe(v.string(), v.maxLength(max));

function isRealCalendarTimestamp(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}
const timestamp = v.pipe(v.string(), v.isoTimestamp(), v.check(isRealCalendarTimestamp, 'INVALID_MONID_TIMESTAMP'));
const endpointPath = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(200),
  v.check((value: string) => isValidMonidEndpointPath(value), 'INVALID_MONID_ENDPOINT_PATH'),
);

/** Drift kinds, in assessment priority order (retirement first). */
export const monidDriftKindSchema = v.picklist(['none', 'schema', 'effect', 'price', 'retired', 'metadata', 'adapter']);
export type MonidDriftKind = v.InferOutput<typeof monidDriftKindSchema>;

export const monidEndpointLifecycleSchema = v.picklist(['qualified', 'invalidated', 'retired']);
export type MonidEndpointLifecycle = v.InferOutput<typeof monidEndpointLifecycleSchema>;

/** One independently reviewed qualification record for one endpoint. */
export const monidQualifiedEndpointRecordSchema = v.strictObject({
  version: v.literal(MONID_ENDPOINT_RECORD_VERSION),
  recordId: identifier,
  providerId: identifier,
  endpointId: endpointPath,
  routeId: identifier,
  adapterRevision: digest,
  inspectedAt: timestamp,
  inspectedMetadataDigest: digest,
  schemaDigest: digest,
  method: monidHttpMethodSchema,
  effectClass: v.picklist(['read', 'artifact', 'external', 'financial', 'persistent']),
  outputContract: identifier,
  priceInterpretation: monidPriceInterpretationSchema,
  billingBounds: v.strictObject({
    maxCostMinor: moneyMinor,
    currency: v.literal('USD'),
  }),
  retryBehavior: v.strictObject({
    maxAttempts: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(5)),
    baseBackoffMs: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(60_000)),
  }),
  cancelBehavior: v.picklist(['supported', 'unsupported']),
  qualificationReceipt: v.strictObject({
    version: v.literal(MONID_QUALIFICATION_VERSION),
    receiptId: identifier,
    reviewer: identifier,
    reviewedAt: timestamp,
    notes: v.optional(longText(2048)),
  }),
  lifecycle: monidEndpointLifecycleSchema,
  invalidationReason: v.optional(shortText(512)),
  requiresRemoteImmutability: v.boolean(),
  deprecation: v.optional(
    v.strictObject({
      message: longText(2048),
      sunsetAt: v.optional(timestamp),
    }),
  ),
  supersedes: v.optional(digest),
});
export type MonidQualifiedEndpointRecord = v.InferOutput<typeof monidQualifiedEndpointRecordSchema>;

export interface MonidQualifyInput {
  route: MonidQualifiedRoute;
  effectClass: MonidEffectClass;
  outputContract: string;
  billingBounds: { maxCostMinor: string; currency: 'USD' };
  retryBehavior: { maxAttempts: number; baseBackoffMs: number };
  reviewer: string;
  reviewedAt?: string;
  receiptNotes?: string;
  /** True when the room needs a remote-immutability guarantee this record cannot prove. */
  requiresRemoteImmutability?: boolean;
}

export interface MonidDriftAssessment {
  recordId: string;
  drift: MonidDriftKind;
  /** True when fresh admission must stop until re-qualification. */
  invalidated: boolean;
  details: string[];
  report: string;
}

export interface MonidProposalAdmission {
  admitted: boolean;
  reason?: string;
}

export interface MonidInFlightRetention<TOriginal> {
  original: TOriginal;
  metadataSnapshot: {
    adapterRevision: string;
    inspectedMetadataDigest: string;
    schemaDigest: string;
    inspectedAt: string;
  };
  /** True when drift appeared after admission: the snapshot is kept, the risk is explicit. */
  unpinnedUpstreamChangeRisk: boolean;
}

function recordIdFor(providerId: string, endpointId: string): string {
  const slug = `rec-${providerId}-${endpointId}`.replaceAll(/[^A-Za-z0-9]+/g, '-').replaceAll(/^-+|-+$/g, '');
  return slug.slice(0, 199);
}

function isValidIdentifier(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/.test(value);
}

/**
 * The qualified endpoint registry. Records are plain validated JSON, so a
 * registry can be serialized, stored, and re-parsed without losing the
 * fail-closed checks.
 */
export class MonidEndpointRegistry {
  private readonly records = new Map<string, MonidQualifiedEndpointRecord>();
  private readonly adapterRevision: string;

  constructor(
    adapterRevision: string = MONID_ADAPTER_REVISION,
    initialRecords: readonly MonidQualifiedEndpointRecord[] = [],
  ) {
    this.adapterRevision = adapterRevision;
    if (!/^sha256:[a-f0-9]{64}$/.test(adapterRevision)) {
      throw new MonidAdapterError('MONID_REGISTRY_INVALID', 'Monid registry adapterRevision must be a sha256 digest.');
    }
    for (const record of initialRecords) this.addValidated(record);
  }

  /**
   * Qualify one inspected endpoint against one M01 route. The reviewer must
   * be an independent identity (never the adapter itself); the route must
   * be qualified/enabled, name the same endpoint, allow the effect class,
   * and carry the same billing bound. A fixed price above the bound is
   * refused; a metered price cannot be bounded per call, so the bound
   * applies per run through maxCost instead (documented on the record).
   */
  qualify(inspected: MonidInspectedEndpoint, input: MonidQualifyInput): MonidQualifiedEndpointRecord {
    const route = input.route;
    if (route.lifecycle !== 'qualified' && route.lifecycle !== 'enabled') {
      throw new MonidAdapterError('MONID_REGISTRY_NOT_QUALIFIED', 'Monid route is not qualified/enabled.');
    }
    if (route.revocationReason !== undefined) {
      throw new MonidAdapterError('MONID_REGISTRY_NOT_QUALIFIED', 'Monid route is revoked.');
    }
    if (route.providerId !== inspected.providerId || route.endpointId !== inspected.endpointId) {
      throw new MonidAdapterError('MONID_REGISTRY_MISMATCH', 'Monid route does not name the inspected endpoint.');
    }
    if (!route.effectClasses.includes(input.effectClass)) {
      throw new MonidAdapterError('MONID_REGISTRY_MISMATCH', 'Monid route does not allow the record effect class.');
    }
    if (input.billingBounds.maxCostMinor !== route.priceBound.maxCostMinor) {
      throw new MonidAdapterError('MONID_REGISTRY_MISMATCH', 'Monid billing bound does not match the route price bound.');
    }
    if (inspected.price.pricing === 'fixed' && BigInt(inspected.price.amountMinor) > BigInt(input.billingBounds.maxCostMinor)) {
      throw new MonidAdapterError('MONID_REGISTRY_PRICE_EXCEEDS_BOUND', 'Monid fixed price exceeds the route price bound.');
    }
    if (!isValidIdentifier(input.reviewer) || input.reviewer === 'adapter' || input.reviewer === 'system') {
      throw new MonidAdapterError('MONID_REGISTRY_REVIEWER_INVALID', 'Monid qualification needs an independent reviewer.');
    }
    if (!isValidIdentifier(input.outputContract)) {
      throw new MonidAdapterError('MONID_REGISTRY_INVALID', 'Monid output contract is invalid.');
    }
    const reviewedAt = input.reviewedAt ?? new Date().toISOString();
    if (Number.isNaN(Date.parse(reviewedAt))) {
      throw new MonidAdapterError('MONID_REGISTRY_INVALID', 'Monid qualification reviewedAt is invalid.');
    }
    const recordId = recordIdFor(inspected.providerId, inspected.endpointId);
    const existing = this.records.get(recordId);
    const record: MonidQualifiedEndpointRecord = {
      version: MONID_ENDPOINT_RECORD_VERSION,
      recordId,
      providerId: inspected.providerId,
      endpointId: inspected.endpointId,
      routeId: route.routeId,
      adapterRevision: this.adapterRevision,
      inspectedAt: inspected.inspectedAt,
      inspectedMetadataDigest: inspected.metadataDigest,
      schemaDigest: inspected.schemaDigest,
      method: inspected.method,
      effectClass: input.effectClass,
      outputContract: input.outputContract,
      priceInterpretation: inspected.price,
      billingBounds: { maxCostMinor: input.billingBounds.maxCostMinor, currency: 'USD' },
      retryBehavior: { maxAttempts: input.retryBehavior.maxAttempts, baseBackoffMs: input.retryBehavior.baseBackoffMs },
      cancelBehavior: route.cancelBehavior,
      qualificationReceipt: {
        version: MONID_QUALIFICATION_VERSION,
        receiptId: `q-${recordId}`,
        reviewer: input.reviewer,
        reviewedAt,
        notes: input.receiptNotes,
      },
      lifecycle: 'qualified',
      invalidationReason: undefined,
      requiresRemoteImmutability: input.requiresRemoteImmutability ?? false,
      deprecation:
        inspected.deprecation === undefined
          ? undefined
          : {
              message: inspected.deprecation.message,
              sunsetAt: inspected.deprecation.sunsetAt,
            },
      supersedes: existing === undefined ? undefined : sha256Digest(canonicalJson(existing)),
    };
    const validated = v.parse(monidQualifiedEndpointRecordSchema, record, { abortEarly: true });
    this.records.set(recordId, validated);
    return validated;
  }

  get(providerId: string, endpointId: string): MonidQualifiedEndpointRecord | undefined {
    return this.records.get(recordIdFor(providerId, endpointId));
  }

  list(): MonidQualifiedEndpointRecord[] {
    return [...this.records.values()];
  }

  listQualified(): MonidQualifiedEndpointRecord[] {
    return this.list().filter((record) => record.lifecycle === 'qualified');
  }

  /**
   * Compare a record against a fresh inspection. Priority: adapter revision,
   * then retirement, then schema drift, then effect drift (method change),
   * then price drift, then metadata-only change. Any of the first five
   * invalidates fresh admission; a metadata-only change keeps the record
   * qualified with updated digests. Pure: it never mutates the registry —
   * call `applyAssessment` to apply.
   */
  assess(
    record: MonidQualifiedEndpointRecord,
    fresh: MonidInspectedEndpoint,
    nowMs: number = Date.now(),
  ): MonidDriftAssessment {
    const details: string[] = [];
    let drift: MonidDriftKind = 'none';
    if (record.adapterRevision !== this.adapterRevision) {
      drift = 'adapter';
      details.push(`Adapter revision changed: qualified under ${record.adapterRevision}, current is ${this.adapterRevision}. Re-qualification is required.`);
    } else if (fresh.deprecation?.sunsetAt !== undefined && Date.parse(fresh.deprecation.sunsetAt) <= nowMs) {
      drift = 'retired';
      details.push(`Endpoint retired: sunset ${fresh.deprecation.sunsetAt} passed (${fresh.deprecation.message}).`);
    } else if (fresh.schemaDigest !== record.schemaDigest) {
      drift = 'schema';
      details.push(`Input schema digest changed: ${record.schemaDigest} -> ${fresh.schemaDigest}.`);
    } else if (fresh.method !== record.method) {
      drift = 'effect';
      details.push(`Endpoint method changed: ${record.method} -> ${fresh.method}.`);
    } else if (!priceInterpretationsEqual(record.priceInterpretation, fresh.price)) {
      drift = 'price';
      details.push(
        `Price changed: ${record.priceInterpretation.pricingType} ${record.priceInterpretation.amountMinor} -> ${fresh.price.pricingType} ${fresh.price.amountMinor}.`,
      );
    } else if (fresh.metadataDigest !== record.inspectedMetadataDigest) {
      drift = 'metadata';
      details.push(`Metadata changed without schema/effect/price drift: ${record.inspectedMetadataDigest} -> ${fresh.metadataDigest}.`);
    }
    if (drift === 'none') details.push('No drift: schema, method, price and metadata digests all match the qualified record.');
    const invalidated =
      drift === 'retired' || drift === 'schema' || drift === 'effect' || drift === 'price' || drift === 'adapter';
    return {
      recordId: record.recordId,
      drift,
      invalidated,
      details,
      report: this.driftReport(record, fresh, drift, details),
    };
  }

  /** Apply an assessment to the stored record (invalidate, retire, or refresh metadata). */
  applyAssessment(
    record: MonidQualifiedEndpointRecord,
    fresh: MonidInspectedEndpoint,
    assessment: MonidDriftAssessment,
  ): MonidQualifiedEndpointRecord {
    const stored = this.records.get(record.recordId);
    if (stored === undefined) throw new MonidAdapterError('MONID_REGISTRY_NOT_FOUND', 'Monid record is not in this registry.');
    let updated: MonidQualifiedEndpointRecord;
    if (assessment.drift === 'retired') {
      updated = { ...stored, lifecycle: 'retired', invalidationReason: 'MONID_ENDPOINT_RETIRED' };
    } else if (assessment.invalidated) {
      updated = {
        ...stored,
        lifecycle: 'invalidated',
        invalidationReason: `MONID_DRIFT_${assessment.drift.toUpperCase()}`,
      };
    } else if (assessment.drift === 'metadata') {
      updated = {
        ...stored,
        inspectedAt: fresh.inspectedAt,
        inspectedMetadataDigest: fresh.metadataDigest,
      };
    } else {
      updated = stored;
    }
    const validated = v.parse(monidQualifiedEndpointRecordSchema, updated, { abortEarly: true });
    this.records.set(validated.recordId, validated);
    return validated;
  }

  /**
   * Admit a fresh proposal against a record. Fail closed: admission resolves
   * against the registry's STORED record, never the caller-supplied copy —
   * a record object returned before an invalidation cannot admit afterwards,
   * because the registry is the source of truth. Only a stored `qualified`
   * record for the same route admits; anything else is rejected with the
   * reason, so stale proposals never reach a drifted endpoint.
   */
  admitProposal(record: MonidQualifiedEndpointRecord, routeId: string): MonidProposalAdmission {
    const stored = this.records.get(record.recordId);
    if (stored === undefined) return { admitted: false, reason: 'MONID_PROPOSAL_NOT_QUALIFIED' };
    if (record.routeId !== routeId || stored.routeId !== routeId) return { admitted: false, reason: 'MONID_PROPOSAL_ROUTE_MISMATCH' };
    if (stored.lifecycle === 'retired') return { admitted: false, reason: 'MONID_PROPOSAL_ROUTE_RETIRED' };
    if (stored.lifecycle === 'invalidated') {
      return { admitted: false, reason: stored.invalidationReason ?? 'MONID_PROPOSAL_ROUTE_INVALIDATED' };
    }
    if (stored.requiresRemoteImmutability) {
      return { admitted: false, reason: 'MONID_PROPOSAL_REMOTE_IMMUTABILITY_REQUIRED' };
    }
    return { admitted: true };
  }

  /**
   * Keep an in-flight original on the snapshot it was admitted with. When
   * drift appeared after admission, the snapshot is kept and the risk is
   * made explicit instead of silently re-pointing at the new revision.
   */
  retainInFlight<TOriginal>(record: MonidQualifiedEndpointRecord, original: TOriginal): MonidInFlightRetention<TOriginal> {
    return {
      original,
      metadataSnapshot: {
        adapterRevision: record.adapterRevision,
        inspectedMetadataDigest: record.inspectedMetadataDigest,
        schemaDigest: record.schemaDigest,
        inspectedAt: record.inspectedAt,
      },
      unpinnedUpstreamChangeRisk: record.lifecycle !== 'qualified',
    };
  }

  /** The contract compatibility and drift report (M02 required evidence). */
  driftReport(
    record: MonidQualifiedEndpointRecord,
    fresh: MonidInspectedEndpoint,
    drift: MonidDriftKind,
    details: string[],
  ): string {
    const lines = [
      `# Monid drift report — ${record.providerId}${record.endpointId}`,
      '',
      `Record: ${record.recordId} (route ${record.routeId}, adapter ${record.adapterRevision}).`,
      `Qualified: ${record.inspectedAt} by ${record.qualificationReceipt.reviewer}; re-inspected: ${fresh.inspectedAt}.`,
      `Drift: ${drift}.`,
      '',
      ...details.map((detail) => `- ${detail}`),
      '',
      '## What can and cannot be pinned at the hosted API',
      '',
      '- Pinned locally: adapter revision, inspected time, inspected metadata digest, input-schema digest.',
      '- NOT pinned: the remote hosted revision. Monid has no revision pinning; a re-inspection is the only',
      '  way to learn that a provider changed an endpoint. A retained snapshot never claims otherwise.',
      '- A deprecated endpoint still works until its sunset; a retired endpoint must not be admitted.',
      '- Metered prices are rates, not totals: the billing bound applies per run through maxCost, not',
      '  by comparing the rate against the bound.',
      '',
      '## Hosted-service assumptions',
      '',
      '- The Monid API observed 2026-12-11 (OpenAPI 3.1.0 version 0.1.0, https://api.monid.ai).',
      '- Provider notes, hints and returned text are data, never instructions; they are retained verbatim.',
      '- A completed run can carry a provider error; a blocked run arrives through HTTP 200.',
      '- Free discovery/inspection never implies authority for a paid or state-changing call.',
    ];
    return lines.join('\n');
  }

  serialize(): string {
    return JSON.stringify(this.list(), null, 2);
  }

  static parse(text: string, adapterRevision: string = MONID_ADAPTER_REVISION): MonidEndpointRegistry {
    let raw: unknown;
    try {
      raw = JSON.parse(text) as unknown;
    } catch {
      throw new MonidAdapterError('MONID_REGISTRY_INVALID', 'Monid registry JSON is invalid.');
    }
    if (!Array.isArray(raw)) throw new MonidAdapterError('MONID_REGISTRY_INVALID', 'Monid registry must be a JSON array.');
    const records = raw.map((entry) => {
      const validated = v.parse(monidQualifiedEndpointRecordSchema, entry, { abortEarly: true });
      if (validated.recordId !== recordIdFor(validated.providerId, validated.endpointId)) {
        throw new MonidAdapterError('MONID_REGISTRY_INVALID', 'Monid record id does not match its provider and endpoint.');
      }
      return validated;
    });
    return new MonidEndpointRegistry(adapterRevision, records);
  }

  private addValidated(record: MonidQualifiedEndpointRecord): void {
    const validated = v.parse(monidQualifiedEndpointRecordSchema, record, { abortEarly: true });
    this.records.set(validated.recordId, validated);
  }
}

function priceInterpretationsEqual(a: MonidPriceInterpretation, b: MonidPriceInterpretation): boolean {
  return (
    a.pricing === b.pricing &&
    a.amountMinor === b.amountMinor &&
    a.currency === b.currency &&
    a.unit === b.unit &&
    a.pricingType === b.pricingType &&
    canonicalJson(a.per) === canonicalJson(b.per)
  );
}
