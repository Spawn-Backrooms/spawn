import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import { resolveResearchRecords } from "../src/trading/research-resolution";
import { trustedResearchFixtureCorpus, TRUSTED_RESEARCH_FIXTURE_TIME } from "../src/trading/trusted-research-fixtures";
import {
  researchDatasetSchema, trustedResearchRecordSchema, RESEARCH_FIXTURE_QUALIFICATION,
  type ResearchCorpusPart, type TrustedResearchRecord,
} from "../src/trading/trusted-research-contracts";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function pureFixture(change?: (part: ResearchCorpusPart) => void) {
  const scope = { owner_id: "kernel-owner", project_id: "kernel-project", room_id: "kernel-room" };
  const corpus = trustedResearchFixtureCorpus(scope.owner_id), datasetId = "kernel-pure-synthetic";
  for (const part of corpus) change?.(part);
  const localClock = Math.max(TRUSTED_RESEARCH_FIXTURE_TIME + 1_000_000, ...corpus.flatMap(part => part.records.map(record => record.clocks.expires_at_ms))) + 1000;
  const producer = hash("pure-kernel-fixture-producer");
  const records = new Map<string, TrustedResearchRecord[]>();
  for (const part of corpus) {
    const encoded = JSON.stringify(part), rawHash = hash(encoded), normalized: TrustedResearchRecord[] = [];
    for (const wire of part.records) {
      const previous = wire.parent_id ? normalized.find(record => record.id === wire.parent_id) : null;
      const body = { version: "spawn.trusted-research-record.v1", scope, dataset_id: datasetId, partition: part.partition,
        qualification: RESEARCH_FIXTURE_QUALIFICATION,
        original: { store_id: "pure-kernel-fixture", original_id: `original-${part.partition}`, original_hash: hash(`original-${part.partition}`),
          raw_byte_hash: rawHash, raw_byte_count: new TextEncoder().encode(encoded).byteLength,
          capture_fact_hash: hash(`synthetic-capture-${part.partition}`) },
        source: { provider_id: "authored_observation_fixture", account_ref: "fixture_account", account_authentication: "unqualified_fixture",
          destination_profile_id: "fixture_local_observation_v1", operation_id: "read_authored_observation_v1", producer_policy_hash: producer,
          request_hash: hash(part.partition), receipt_id: null, rights_hash: hash("synthetic-rights"), rights_version: 1,
          source_universe: ["authored-source"], source_universe_hash: hash(["authored-source"]), gaps: [], exclusions: [] },
        normalizer_version: "trusted_fixture_normalizer_v1", dataset_version: "trusted_fixture_dataset_v1",
        id: wire.id, lineage: wire.lineage, revision: wire.revision, previous_hash: previous?.record_hash ?? null,
        source_event_id: wire.source_event_id, source_id: wire.source_id,
        clocks: { ...wire.clocks, received_at_ms: localClock - 2, recorded_at_ms: localClock - 1, locally_usable_at_ms: localClock },
        payload: wire.payload, payload_hash: hash(wire.payload) };
      normalized.push(trustedResearchRecordSchema.parse({ ...body, record_hash: hash(body) }));
    }
    records.set(part.partition, normalized);
  }
  const identities = corpus[0].records.filter(record => record.payload.kind === "identity").map(record =>
    record.payload.kind === "identity" ? record.payload.asset : null);
  const body = { version: "spawn.trusted-research-dataset.v1", id: datasetId, scope, qualification: RESEARCH_FIXTURE_QUALIFICATION,
    allocation_id: hash("pure-allocation"), producer_policy_hash: producer, corpus_id: "authored-paired-corpus-v1", grant_hash: hash("synthetic-grant"),
    state: "sealed", reason: null, seal_at_ms: localClock,
    partitions: corpus.map(part => ({ partition: part.partition, plan_id: `plan-${part.partition}`, original_id: `original-${part.partition}`,
      raw_hash: hash(JSON.stringify(part)), record_hashes: records.get(part.partition)!.map(record => record.record_hash) })),
    assets: identities, intervals: corpus.map(part => ({ start_ms: Math.min(...part.records.map(record => record.clocks.event_at_ms)),
      end_ms: Math.max(...part.records.map(record => record.clocks.expires_at_ms)) })),
    source_event_ids: corpus.flatMap(part => part.records.map(record => record.source_event_id)),
    untouched_scope: "native_sql_owner_only", live_execution_available: false };
  const dataset = researchDatasetSchema.parse({ ...body, manifest_hash: hash(body) });
  return { dataset, records };
}


// The dataset manifest binds its records twice over: source_event_ids
// lists every source event the corpus was built from and
// producer_policy_hash names the producer policy they were produced
// under. A record outside either binding is not part of this dataset,
// however well its own hashes and revision chain check out.
describe("research record source binding", () => {
  it("resolves the fixture corpus as built", () => {
    const fixture = pureFixture();
    const result = resolveResearchRecords(fixture.dataset, fixture.records.get("train")!,
      TRUSTED_RESEARCH_FIXTURE_TIME + 10_000);
    expect(result.status).toBe("resolved");
  });

  it("refuses a record whose source event is outside the dataset manifest", () => {
    const fixture = pureFixture();
    const dataset = clone(fixture.dataset);
    const train = fixture.records.get("train")!;
    dataset.source_event_ids = dataset.source_event_ids.filter(
      (id) => id !== train[0]!.source_event_id);
    const { manifest_hash: _retained, ...body } = dataset;
    dataset.manifest_hash = hash(body);
    expect(() => resolveResearchRecords(dataset, train,
      TRUSTED_RESEARCH_FIXTURE_TIME + 10_000)).toThrowError(
      expect.objectContaining({ code: "RESEARCH_RECORD_SCOPE_MISMATCH" }));
  });

  it("refuses records produced under a different producer policy", () => {
    const fixture = pureFixture();
    const dataset = clone(fixture.dataset);
    dataset.producer_policy_hash = hash("another-producer-policy");
    const { manifest_hash: _retained, ...body } = dataset;
    dataset.manifest_hash = hash(body);
    expect(() => resolveResearchRecords(dataset, fixture.records.get("train")!,
      TRUSTED_RESEARCH_FIXTURE_TIME + 10_000)).toThrowError(
      expect.objectContaining({ code: "RESEARCH_RECORD_SCOPE_MISMATCH" }));
  });
});
