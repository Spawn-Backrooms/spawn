import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import { resolveResearchRecords } from "../src/trading/research-resolution";
import { trustedResearchFixtureCorpus, TRUSTED_RESEARCH_FIXTURE_TIME } from "../src/trading/trusted-research-fixtures";
import {
  researchDatasetSchema, trustedResearchRecordSchema, RESEARCH_FIXTURE_QUALIFICATION,
  type ResearchCorpusPart, type TrustedResearchRecord,
} from "../src/trading/trusted-research-contracts";

// Minimal sealed-dataset builder over the authored fixture corpus, mirroring
// the kernel test's pureFixture normalization.
function fixture(change?: (part: ResearchCorpusPart) => void) {
  const scope = { owner_id: "kernel-owner", project_id: "kernel-project", room_id: "kernel-room" };
  const corpus = trustedResearchFixtureCorpus(scope.owner_id), datasetId = "kernel-pure-synthetic";
  for (const part of corpus) change?.(part);
  const localClock = Math.max(TRUSTED_RESEARCH_FIXTURE_TIME + 1_000_000,
    ...corpus.flatMap(part => part.records.map(record => record.clocks.expires_at_ms))) + 1000;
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

function unknownAvailability(id: string) {
  return (part: ResearchCorpusPart) => {
    if (part.partition !== "train") return;
    const record = part.records.find(candidate => candidate.id === id)!;
    record.clocks = { ...record.clocks, historical_first_available_at_ms: null, available_at_ms: null };
  };
}

describe("research resolution availability refusals", () => {
  // Cut after the fourth ordinary-base mark revision (start + 30_000) and the
  // semantic correction (available start + 35_000), before the fixture's
  // unknown-availability record event (start + 40_000).
  const cut = TRUSTED_RESEARCH_FIXTURE_TIME + 35_000;

  it("resolves the unmodified fixture at the cut", () => {
    const { dataset, records } = fixture();
    const result = resolveResearchRecords(dataset, records.get("train")!, cut);
    expect(result.status).toBe("resolved");
  });

  it("does not let a superseded revision's unknown availability refuse a proven later revision", () => {
    // Revision 1 of the marks lineage has unknown first availability, but
    // revision 4 is selected and its own availability is proven at the cut.
    const { dataset, records } = fixture(unknownAvailability("train-ordinary-base-mark-0"));
    const result = resolveResearchRecords(dataset, records.get("train")!, cut);
    expect(result.status).toBe("resolved");
    expect(result.records.find(record => record.lineage === "train-ordinary-base-marks")?.revision).toBe(4);
  });

  it("still refuses when the latest revision's availability is unknown", () => {
    // Revision 4 might have superseded revision 3 before the cut; selecting
    // revision 3 would not be causal without knowing when revision 4 landed.
    const { dataset, records } = fixture(unknownAvailability("train-ordinary-base-mark-3"));
    const result = resolveResearchRecords(dataset, records.get("train")!, cut);
    expect(result.status).toBe("refused");
    expect(result.reason).toBe("RESEARCH_FIRST_AVAILABILITY_UNKNOWN");
  });

  it.each(["historical_first_available_at_ms", "effective_from_ms"] as const)(
    "keeps revision 3 until revision 4 reaches its known %s bound", field => {
      // Revision 4's availability is unknown, but a known clock bound proves
      // it cannot govern until after the cut, so revision 3 still resolves.
      // At the bound itself the unknown availability must refuse again.
      const { dataset, records } = fixture(part => {
        if (part.partition !== "train") return;
        const mark = part.records.find(record => record.id === "train-ordinary-base-mark-3")!;
        mark.clocks = { ...mark.clocks, available_at_ms: null, [field]: cut + 1 };
      });
      const train = records.get("train")!;
      const at = (t: number) => {
        const result = resolveResearchRecords(dataset, train, t);
        return [result.status, result.reason,
          result.records.find(record => record.lineage === "train-ordinary-base-marks")?.revision];
      };
      expect(at(cut)).toEqual(["resolved", null, 3]);
      expect(at(cut + 1)).toEqual(["refused", "RESEARCH_FIRST_AVAILABILITY_UNKNOWN", 3]);
    });
});
