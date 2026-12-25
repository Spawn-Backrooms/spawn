/**
 * Portable SPAWN Observatory presentation contract, version 1.
 *
 * These declarations describe data and the shared public API. Runtime validation
 * is mandatory: TypeScript cannot establish graph joins, scope authorization,
 * source ownership, immutable revision equality, canonical numeric strings or
 * calendar validity. Source-owned payloads remain JSON, not execution authority.
 */
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
export interface JsonObject { [key: string]: JsonValue; }
export type DeepReadonly<T> = T extends JsonPrimitive ? T
  : T extends readonly (infer Item)[] ? readonly DeepReadonly<Item>[]
  : T extends object ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> } : T;

/** Opaque source identity; matching display names, addresses or hashes never join identities. */
export type EntityKind = 'assembly' | 'visual_asset' | 'campus' | 'district'
  | 'room_family' | 'visual_variant' | 'template' | 'room_blueprint' | 'room'
  | 'shared_facility' | 'owner' | 'project' | 'installation' | 'service'
  | 'participant' | 'workflow' | 'workflow_stage' | 'job' | 'artifact'
  | 'review' | 'method_release' | 'obligation' | 'account';
export type EdgeKind = 'capability_offer' | 'permitted_contact' | 'observed_exchange'
  | 'work_dependency' | 'method_lineage' | 'economic_movement';
export type ReferenceKind = EntityKind | EdgeKind | 'asset_binding';
export interface WorldRef<Kind extends ReferenceKind = ReferenceKind> {
  source_id: string;
  kind: Kind;
  id: string;
}
export type EntityRef<Kind extends EntityKind = EntityKind> = WorldRef<Kind>;
export type EdgeRef<Kind extends EdgeKind = EdgeKind> = WorldRef<Kind>;
export type AssetBindingRef = WorldRef<'asset_binding'>;
export interface VisibilityScopeRef { id: string; revision: string; }

/** Canonical UTC timestamp: YYYY-MM-DDTHH:mm:ss[.sss]Z; runtime checks the calendar. */
export type WorldTimestamp = string;
export type SourceEvidenceClass = 'illustrative' | 'synthetic' | 'source_observed';
export type EvidenceClass = SourceEvidenceClass | 'derived';
export type Verification = 'unverified' | 'source_asserted' | 'independently_verified' | 'failed';
export type Availability = 'available' | 'unavailable' | 'redacted' | 'unknown';
export type Freshness = 'current' | 'stale' | 'unknown';
export type Completeness = 'complete' | 'partial' | 'unknown';
export type WorldMode = 'illustrative' | 'fixture' | 'observed' | 'mixed';
export type AttachmentPort = 'IN' | 'OUT' | 'ECON' | 'GOV';

export interface SourceRecordRef { source_id: string; record_id: string; revision: string; }
export interface Evidence {
  class: EvidenceClass;
  verification: Verification;
  records: SourceRecordRef[];
}
export interface SourceCursor {
  /** Nonnegative safe integer, never a timestamp-derived source identity. */
  sequence: number;
  token: string;
}
export interface SourceRevision {
  source_id: string;
  revision: string;
  cursor: SourceCursor;
  evidence_class: SourceEvidenceClass;
  availability: Availability;
  freshness: Freshness;
}

export type IdentityField = 'visual_asset_id' | 'blueprint_id' | 'room_id'
  | 'project_ref' | 'installation_ref' | 'service_id' | 'service_revision';
/** Missing mappings are explicit nulls. Each non-null foreign identity needs a typed link. */
export interface WorldIdentity {
  visual_asset_id: string | null;
  blueprint_id: string | null;
  room_id: string | null;
  project_ref: string | null;
  installation_ref: string | null;
  service_id: string | null;
  service_revision: string | null;
}
export interface EntityAxes {
  ownership: 'known' | 'unknown' | 'not_applicable';
  visibility: 'public' | 'scoped' | 'redacted' | 'unknown';
  lifecycle: 'active' | 'inactive' | 'withdrawn' | 'retired' | 'unknown' | 'not_applicable';
  connectivity: 'connected' | 'disconnected' | 'unknown' | 'not_applicable';
  action_authority: 'unavailable' | 'external_review' | 'not_applicable';
}
export interface LinkTargetKinds {
  campus: 'campus';
  district: 'district';
  family: 'room_family';
  variant: 'visual_variant';
  template: 'template';
  facility: 'shared_facility';
  owner: 'owner';
  project: 'project';
  installation: 'installation';
  blueprint: 'room_blueprint';
  room: 'room';
  service: 'service';
  workflow: 'workflow';
  stage: 'workflow_stage';
  artifact: 'artifact';
  review: 'review';
  method: 'method_release';
  participant: 'participant';
  account: 'account';
  dependency: 'job' | 'workflow' | 'workflow_stage' | 'artifact' | 'room';
  derived_from: 'artifact' | 'method_release';
}
export type EntityLink = {
  [Role in keyof LinkTargetKinds]: { role: Role; target: EntityRef<LinkTargetKinds[Role]> }
}[keyof LinkTargetKinds];
export interface WorldEntityV1 {
  ref: EntityRef;
  revision: string;
  label: string | null;
  identity: WorldIdentity;
  links: EntityLink[];
  evidence: Evidence;
  availability: Availability;
  freshness: Freshness;
  completeness: Completeness;
  axes: EntityAxes;
  /** Domain-specific artifact/work details remain source-owned JSON. */
  payload: JsonObject;
}

export type Unknown = { status: 'unknown' };
export type NotApplicable = { status: 'not_applicable' };
export interface KnownAmount {
  status: 'known';
  /** Canonical nonnegative integer string, at most 78 digits. Never convert to a float. */
  value: string;
  /** ASCII unit identifier beginning with a letter; maximum 96 characters. */
  unit: string;
  /** Integer decimal scale in [0, 18]. */
  scale: number;
}
export type Amount = KnownAmount | Unknown | NotApplicable;
export type AuthorityInterval = {
  status: 'known';
  not_before: WorldTimestamp;
  not_after: WorldTimestamp;
  source_record: SourceRecordRef;
} | Unknown | NotApplicable;
export type ExecutionOriginal = { status: 'known'; id: string } | Unknown | NotApplicable;
export interface EdgeAttachment { source: AttachmentPort | null; target: AttachmentPort | null; }

interface EdgeBase<Kind extends EdgeKind, Source extends EntityKind, Target extends EntityKind, Semantics> {
  ref: EdgeRef<Kind>;
  revision: string;
  source: EntityRef<Source>;
  target: EntityRef<Target>;
  evidence: Evidence;
  /** Hidden relationship topology is omitted, never represented as a redacted edge census. */
  availability: Exclude<Availability, 'redacted'>;
  freshness: Freshness;
  completeness: Completeness;
  attachment: EdgeAttachment;
  semantics: Semantics;
}
export interface CapabilityOfferSemantics {
  state: 'available' | 'withdrawn' | 'unknown';
  service_revision: string;
}
export type CapabilityOfferEdge = EdgeBase<'capability_offer', 'room' | 'installation', 'service', CapabilityOfferSemantics>;
export type ContactEndpointKind = 'room' | 'participant' | 'installation' | 'service';
export interface PermittedContactSemantics {
  state: 'permitted' | 'denied' | 'unknown';
  message_class: string;
  authority_interval: AuthorityInterval;
}
export type PermittedContactEdge = EdgeBase<'permitted_contact', ContactEndpointKind, ContactEndpointKind, PermittedContactSemantics>;
export type ExchangeEndpointKind = ContactEndpointKind | 'job' | 'artifact';
export interface ObservedExchangeSemantics {
  state: 'proposed' | 'queued' | 'sent' | 'accepted' | 'refused' | 'cancelled' | 'failed' | 'unknown';
  message_class: string;
  authority_interval: AuthorityInterval;
  execution_original: ExecutionOriginal;
}
export type ObservedExchangeEdge = EdgeBase<'observed_exchange', ExchangeEndpointKind, ExchangeEndpointKind, ObservedExchangeSemantics>;
export type DependencyEndpointKind = 'room' | 'job' | 'workflow' | 'workflow_stage' | 'artifact' | 'visual_asset';
export interface WorkDependencySemantics {
  state: 'proposed' | 'pending' | 'satisfied' | 'failed' | 'cancelled' | 'unknown';
  dependency_kind: string;
}
export type WorkDependencyEdge = EdgeBase<'work_dependency', DependencyEndpointKind, DependencyEndpointKind, WorkDependencySemantics>;
export interface MethodLineageSemantics {
  relation: 'release' | 'fork' | 'derived_from';
  rights: 'available' | 'unavailable' | 'unknown';
}
export type MethodLineageEdge = EdgeBase<'method_lineage', 'method_release' | 'artifact', 'method_release' | 'artifact' | 'room', MethodLineageSemantics>;
export type EconomicEndpointKind = 'account' | 'obligation' | 'room' | 'job' | 'visual_asset';
export interface EconomicMovementSemantics {
  state: 'proposed' | 'observed' | 'reconciled' | 'unknown';
  amount: Amount;
  ledger: 'prepaid' | 'commercial' | 'treasury' | 'cost' | 'unknown';
  finality: 'pending' | 'final' | 'unknown' | 'not_applicable';
}
export type EconomicMovementEdge = EdgeBase<'economic_movement', EconomicEndpointKind, EconomicEndpointKind, EconomicMovementSemantics>;
/** Discrimination follows the wire record's ref.kind; no invented flat kind field. */
export type WorldEdgeV1 = CapabilityOfferEdge | PermittedContactEdge | ObservedExchangeEdge
  | WorkDependencyEdge | MethodLineageEdge | EconomicMovementEdge;

export type AssetSubjectKind = 'room' | 'room_blueprint' | 'shared_facility' | 'room_family' | 'visual_variant' | 'template';
interface AssetBindingBase {
  ref: AssetBindingRef;
  revision: string;
  visual_asset: EntityRef<'visual_asset'>;
  evidence: Evidence;
}
export type AssetBindingV1 = AssetBindingBase & (
  { status: 'bound'; subject: EntityRef<AssetSubjectKind>; representation_role: string }
  | { status: 'unavailable'; subject: null; representation_role: null }
);
export interface WorldCapability {
  key: 'inspect' | 'replay' | 'export' | 'review_handoff';
  source_id: string;
  availability: 'available' | 'unavailable';
  reason: string;
}

export interface WorldSnapshotV1 {
  schema_version: 'spawn-observatory.world/v1';
  mode: WorldMode;
  snapshot_id: string;
  as_of: WorldTimestamp;
  visibility_scope_ref: VisibilityScopeRef;
  completeness: Completeness;
  source_revisions: SourceRevision[];
  entities: WorldEntityV1[];
  edges: WorldEdgeV1[];
  asset_bindings: AssetBindingV1[];
  capabilities: WorldCapability[];
}
export type WorldChangeV1 =
  | { op: 'put_entity'; entity: WorldEntityV1; expected_revision: string | null }
  | { op: 'delete_entity'; ref: EntityRef; expected_revision: string }
  | { op: 'put_edge'; edge: WorldEdgeV1; expected_revision: string | null }
  | { op: 'delete_edge'; ref: EdgeRef; expected_revision: string }
  | { op: 'put_binding'; binding: AssetBindingV1; expected_revision: string | null }
  | { op: 'delete_binding'; ref: AssetBindingRef; expected_revision: string };
export interface WorldEventV1 {
  schema_version: 'spawn-observatory.event/v1';
  event_id: string;
  source_id: string;
  source_revision: string;
  next_source_revision: string;
  base_snapshot_id: string;
  visibility_scope_ref: VisibilityScopeRef;
  sequence: number;
  cursor: string;
  occurred_at: WorldTimestamp;
  recorded_at: WorldTimestamp;
  changes: WorldChangeV1[];
}

export interface WorldState {
  readonly schema_version: 'spawn-observatory.state/v1';
  readonly snapshot: DeepReadonly<WorldSnapshotV1>;
  readonly entities: Readonly<Record<string, DeepReadonly<WorldEntityV1>>>;
  readonly edges: Readonly<Record<string, DeepReadonly<WorldEdgeV1>>>;
  readonly assetBindings: Readonly<Record<string, DeepReadonly<AssetBindingV1>>>;
  readonly sources: Readonly<Record<string, DeepReadonly<SourceRevision>>>;
  /** Compact SHA-256 event keys/fingerprints; no retained raw event payloads. */
  readonly appliedEvents: readonly Readonly<{ key: string; fingerprint: string }>[];
  readonly revokedScopes: readonly string[];
  /** SHA-256 source-ID keys retain prior cohorts across scope replacement. */
  readonly sourceCohorts: Readonly<Record<string, SourceEvidenceClass>>;
}
export interface Selection {
  visibility_scope_ref: VisibilityScopeRef;
  ref: EntityRef;
  port?: AttachmentPort | null;
}
export interface ResolvedSelection {
  visibility_scope_ref: VisibilityScopeRef;
  ref: EntityRef;
  port: AttachmentPort | null;
  entity: WorldEntityV1;
}
export interface IllustrativeBuilding extends JsonObject { id: string; label: string | null; }
export interface IllustrativeRoute extends JsonObject { id: string; source: string; target: string; }
/** Exact legacy geometry metadata is preserved as source JSON by the compatibility selector. */
export interface IllustrativeWorld extends JsonObject {
  buildings: IllustrativeBuilding[];
  workRoutes: IllustrativeRoute[];
  economicLinks: IllustrativeRoute[];
}

export const SNAPSHOT_VERSION: 'spawn-observatory.world/v1';
export const EVENT_VERSION: 'spawn-observatory.event/v1';
export const LIMITS: Readonly<{ entities: 20000; edges: 40000; sources: 256; changes: 20000; bytes: 16777216; depth: 24 }>;
export const ENTITY_KINDS: readonly EntityKind[];
export const EDGE_KINDS: readonly EdgeKind[];
export const IDENTITY_FIELDS: readonly IdentityField[];
export class WorldContractError extends Error { constructor(code: string); code: string; }
export function requireWorld(condition: unknown, code?: string): asserts condition;
export function timestamp(value: unknown): asserts value is WorldTimestamp;
export function assertJson(value: unknown): asserts value is JsonValue;
export function cloneJson<T>(value: T): T;
export function freezeJson<T>(value: T): DeepReadonly<T>;
export function stableStringify(value: unknown): string;
export function validateRef<Kind extends ReferenceKind = EntityKind>(ref: unknown, kinds?: readonly Kind[]): WorldRef<Kind>;
export function refKey(ref: WorldRef): string;
export function scopeKey(scope: VisibilityScopeRef): string;
export function validateAmount(value: unknown): Amount;
export function validateSnapshot(snapshot: unknown): WorldSnapshotV1;
/** Envelope validation only; applyEvents validates the complete atomic candidate graph. */
export function validateEvent(event: unknown): WorldEventV1;
export function makeEvidence(source_id: string, record_id: string, revision: string, evidenceClass?: EvidenceClass): Evidence;
export interface MakeEntityOptions {
  ref: EntityRef;
  label?: string | null;
  revision?: string;
  identity?: Partial<WorldIdentity>;
  links?: EntityLink[];
  payload?: JsonObject;
  evidence?: Evidence;
  availability?: Availability;
  freshness?: Freshness;
  completeness?: Completeness;
  axes?: Partial<EntityAxes>;
}
export function makeEntity(options: MakeEntityOptions): WorldEntityV1;

export function applySnapshot(previous: WorldState | null, input: unknown): WorldState;
export function applyEvents(previous: WorldState, inputs: readonly DeepReadonly<WorldEventV1>[]): WorldState;
export function serializeSnapshot(state: WorldState): string;
export function replay(snapshot: DeepReadonly<WorldSnapshotV1>, events: readonly DeepReadonly<WorldEventV1>[], count?: number): WorldState;
export function selectEntity(state: WorldState, ref: EntityRef): DeepReadonly<WorldEntityV1> | null;
export function selectWorld(state: WorldState): DeepReadonly<WorldSnapshotV1>;
export function resolveSelection(state: WorldState, selection?: DeepReadonly<Selection> | null): DeepReadonly<ResolvedSelection> | null;
export function selectIllustrativeWorld(state: WorldState): DeepReadonly<IllustrativeWorld>;
export function joinIllustrativeDiagram<T extends JsonObject>(data: DeepReadonly<IllustrativeWorld>, projection: T): DeepReadonly<T>;

/** Adapters keep synthetic/illustrative provenance and invoke no production API. */
export const ILLUSTRATIVE_SOURCE: 'observatory:authored-assembly-v1';
export const WORLD_MANIFEST_SHA256: '3b2c6e41eca96bd055c26c18bcfe4baa806e4637166ec963f41279c3aa747152';
export const WORLD_CANONICAL_SHA256: 'd19dd4f2079f2ba7c0912619b796475f7f5885a24ed91c1a15e9408c07e8ba9d';
export function illustrativeAssetRef(id: string): EntityRef<'visual_asset'>;
export function adaptIllustrativeWorld(input: unknown): WorldSnapshotV1;
export const SYNTHETIC_SOURCE: 'fixture:directory-v1';
export function syntheticRef<Kind extends ReferenceKind>(kind: Kind, id: string): WorldRef<Kind>;
export function adaptSyntheticSnapshot(input: unknown): WorldSnapshotV1;
export function createSyntheticSnapshot(): WorldSnapshotV1;
