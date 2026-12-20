import { expect, it } from "vitest";
import { DomainError, hash } from "../src/common";
import {
  assessBullRoomCoverage,
  type BullCoverageReader,
} from "../src/external-work/bull-room-coverage";

const validCatalogue = {
  version: 1 as const,
  rooms: [
    {
      id: "room-alpha",
      definition_hash: "sha256:" + "a".repeat(64),
      input: "brief",
      deliverable: "report",
      acceptance: "complete",
      stages: [{ id: "draft", contributor: "agent" as const, evidence: "text" as const }],
      exchanges: [],
    },
  ],
  native_targets: [],
};

it("rejects malformed coverage catalogues with DomainError BULL_COVERAGE_CATALOGUE_INVALID (422) instead of raw ZodError", async () => {
  await expect(assessBullRoomCoverage({ version: 2 })).rejects.toSatisfy(
    (err: unknown) => err instanceof DomainError && err.code === "BULL_COVERAGE_CATALOGUE_INVALID" && err.status === 422,
  );
  await expect(assessBullRoomCoverage(null)).rejects.toSatisfy(
    (err: unknown) => err instanceof DomainError && err.code === "BULL_COVERAGE_CATALOGUE_INVALID" && err.status === 422,
  );
});

it("treats explicit undefined entries in Partial<BullCoverageLimits> as defaults instead of crashing CoverageBudget", async () => {
  const report = await assessBullRoomCoverage(validCatalogue, undefined, {
    maxPages: undefined,
    maxOffers: undefined,
  });
  expect(report.rooms).toHaveLength(1);
  expect(report.rooms[0]?.id).toBe("room-alpha");
});

it("skips an unavailable offer instead of failing the whole census", async () => {
  const card = {
    schema_version: "room_service.v1" as const,
    service_id: "service.review",
    room_id: "room-alpha",
    version: 1,
    name: "Engineering review",
    description: "One accepted compatibility report",
    contact_public_agent_id: "public-engineer",
    offer_id: "offer",
    offer_version: 1,
    agent_version: 1,
    capability: "review",
    input_schema: "brief_v1" as const,
    output_schemas: ["report_v1"],
    max_request_bytes: 1024,
    max_run_micro_usd: "1000",
    cancellation_terms_hash: hash("cancellation"),
    unavailable_reason: null as string | null,
  };
  const offer = (availability: "available" | "unavailable") => ({
    card: {
      ...card,
      availability,
      unavailable_reason: availability === "available" ? null : "paused",
    },
    service_revision: hash("revision"),
    price_micro_usdc: "25000000",
    currency: "USDC",
    chain: "base",
    turnaround_ms: 3600000,
    reviewer_id: "reviewer-public",
    qualification_evidence_hash: hash("evidence"),
    available_slots: 1,
  });
  const reader: BullCoverageReader = {
    bindings: async () => ["room-alpha"],
    page: async () => ({
      offers: [offer("available"), offer("unavailable")],
      next_cursor: null,
    }),
    acceptedQualification: async () => null,
  };
  const report = await assessBullRoomCoverage(validCatalogue, reader);
  expect(report.rooms[0]?.status).toBe("work_sample_unverified");
});

it("rejects a corrupt availability instead of silently skipping the offer", async () => {
  const card = {
    schema_version: "room_service.v1" as const,
    service_id: "service.review",
    room_id: "room-alpha",
    version: 1,
    name: "Engineering review",
    description: "One accepted compatibility report",
    contact_public_agent_id: "public-engineer",
    offer_id: "offer",
    offer_version: 1,
    agent_version: 1,
    capability: "review",
    input_schema: "brief_v1" as const,
    output_schemas: ["report_v1"],
    max_request_bytes: 1024,
    max_run_micro_usd: "1000",
    cancellation_terms_hash: hash("cancellation"),
    unavailable_reason: null as string | null,
  };
  const offerWith = (availability: unknown) => ({
    card: { ...card, availability },
    service_revision: hash("revision"),
    price_micro_usdc: "25000000",
    currency: "USDC",
    chain: "base",
    turnaround_ms: 3600000,
    reviewer_id: "reviewer-public",
    qualification_evidence_hash: hash("evidence"),
    available_slots: 1,
  });
  const readerFor = (offers: unknown[]) =>
    ({
      bindings: async () => ["room-alpha"],
      page: async () => ({ offers, next_cursor: null }),
      acceptedQualification: async () => null,
    }) as unknown as BullCoverageReader;
  // A typo, a missing value, and an unknown value are all corrupt
  // discovery responses, not paused offers.
  for (const bad of ["availble", undefined, "paused"]) {
    await expect(
      assessBullRoomCoverage(validCatalogue, readerFor([offerWith(bad)])),
    ).rejects.toThrow("Invalid Bull discovery response");
  }
});

it("rejects conflicting snapshots of a service on a later discovery page", async () => {
  const card = {
    schema_version: "room_service.v1" as const,
    service_id: "service.review",
    room_id: "room-alpha",
    version: 1,
    name: "Engineering review",
    description: "One accepted compatibility report",
    contact_public_agent_id: "public-engineer",
    offer_id: "offer",
    offer_version: 1,
    agent_version: 1,
    capability: "review",
    input_schema: "brief_v1" as const,
    output_schemas: ["report_v1"],
    max_request_bytes: 1024,
    max_run_micro_usd: "1000",
    cancellation_terms_hash: hash("cancellation"),
    unavailable_reason: null as string | null,
  };
  const offer = {
    card: { ...card, availability: "available" as const, unavailable_reason: null },
    service_revision: hash("revision"),
    price_micro_usdc: "25000000",
    currency: "USDC",
    chain: "base",
    turnaround_ms: 3600000,
    reviewer_id: "reviewer-public",
    qualification_evidence_hash: hash("evidence"),
    available_slots: 1,
  };
  const reader: BullCoverageReader = {
    bindings: async () => ["room-alpha"],
    page: async (_room, after) =>
      after === "" ? { offers: [offer], next_cursor: "page-2" } : { offers: [{ ...offer, price_micro_usdc: "25000001" }], next_cursor: null },
    acceptedQualification: async () => null,
  };
  await expect(assessBullRoomCoverage(validCatalogue, reader)).rejects.toThrow(
    "Invalid Bull discovery response",
  );
});

it("accepts a service available on page two after an unavailable page one", async () => {
  const card = {
    schema_version: "room_service.v1" as const,
    service_id: "service.review",
    room_id: "room-alpha",
    version: 1,
    name: "Engineering review",
    description: "One accepted compatibility report",
    contact_public_agent_id: "public-engineer",
    offer_id: "offer",
    offer_version: 1,
    agent_version: 1,
    capability: "review",
    input_schema: "brief_v1" as const,
    output_schemas: ["report_v1"],
    max_request_bytes: 1024,
    max_run_micro_usd: "1000",
    cancellation_terms_hash: hash("cancellation"),
    unavailable_reason: null as string | null,
  };
  const offer = (availability: "available" | "unavailable") => ({
    card: {
      ...card,
      availability,
      unavailable_reason: availability === "available" ? null : "paused",
    },
    service_revision: hash("revision"),
    price_micro_usdc: "25000000",
    currency: "USDC",
    chain: "base",
    turnaround_ms: 3600000,
    reviewer_id: "reviewer-public",
    qualification_evidence_hash: hash("evidence"),
    available_slots: 1,
  });
  const reader: BullCoverageReader = {
    bindings: async () => ["room-alpha"],
    page: async (_room, after) =>
      after === ""
        ? { offers: [offer("unavailable")], next_cursor: "page-2" }
        : { offers: [offer("available")], next_cursor: null },
    acceptedQualification: async () => null,
  };
  const report = await assessBullRoomCoverage(validCatalogue, reader);
  expect(report.rooms[0]?.status).toBe("work_sample_unverified");
});

it("refuses a catalogue room exchanging with itself instead of a peer", async () => {
  // Exchange directions are peer directions: the coverage report marks
  // each one requires_peer_receipt, so a room naming itself inflates its
  // peer coverage with a direction no peer can ever receipt.
  const selfExchange = {
    ...validCatalogue,
    rooms: [
      {
        ...validCatalogue.rooms[0],
        exchanges: [{ target: "room-alpha", request: "Ask itself" }],
      },
    ],
  };
  await expect(assessBullRoomCoverage(selfExchange)).rejects.toSatisfy(
    (err: unknown) =>
      err instanceof DomainError && err.code === "BULL_COVERAGE_CATALOGUE_INVALID",
  );
  const peerExchange = {
    ...validCatalogue,
    rooms: [
      {
        ...validCatalogue.rooms[0],
        exchanges: [{ target: "room-beta", request: "Ask a peer" }],
      },
      { ...validCatalogue.rooms[0], id: "room-beta" },
    ],
  };
  const report = await assessBullRoomCoverage(peerExchange);
  expect(report.directions).toHaveLength(1);
  expect(report.directions[0]).toMatchObject({ from: "room-alpha", to: "room-beta" });
});

it("counts a repeated offer once instead of listing it twice and burning sample budget", async () => {
  const card = {
    schema_version: "room_service.v1" as const,
    service_id: "service.review",
    room_id: "room-alpha",
    version: 1,
    name: "Engineering review",
    description: "One accepted compatibility report",
    contact_public_agent_id: "public-engineer",
    offer_id: "offer",
    offer_version: 1,
    agent_version: 1,
    capability: "review",
    input_schema: "brief_v1" as const,
    output_schemas: ["report_v1"],
    max_request_bytes: 1024,
    max_run_micro_usd: "1000",
    cancellation_terms_hash: hash("cancellation"),
    unavailable_reason: null as string | null,
    availability: "available" as const,
  };
  const qualification = {
    schema: "bull_service_qualification.v1" as const,
    definition_hash: validCatalogue.rooms[0].definition_hash,
    service_card_hash: hash(card),
    reviewer_id: "reviewer-public",
    input_hash: hash("input"),
    artifact_hash: hash("artifact"),
    review_hash: hash("review"),
    stages: [
      {
        id: "draft",
        contributor: "agent" as const,
        evidence: "text" as const,
        receipt_hash: hash("receipt"),
      },
    ],
  };
  const offer = {
    card,
    service_revision: hash("revision"),
    price_micro_usdc: "25000000",
    currency: "USDC",
    chain: "base",
    turnaround_ms: 3600000,
    reviewer_id: "reviewer-public",
    qualification_evidence_hash: hash(qualification),
    available_slots: 1,
  };
  let sampleReads = 0;
  const reader: BullCoverageReader = {
    bindings: async () => ["room-alpha"],
    // Overlapping directory pages repeat the same offer.
    page: async (_room, after) =>
      after === ""
        ? { offers: [offer], next_cursor: "service.review" }
        : { offers: [offer], next_cursor: null },
    acceptedQualification: async () => {
      sampleReads++;
      return qualification;
    },
  };
  const report = await assessBullRoomCoverage(validCatalogue, reader);
  expect(report.rooms[0]?.status).toBe("qualified_offer");
  expect(report.rooms[0]?.qualified).toHaveLength(1);
  expect(report.rooms[0]?.stages[0]?.qualification_samples).toHaveLength(1);
  expect(sampleReads).toBe(1);
  expect(report.census?.used.maxSamples).toBe(1);
  // The exact repeat on the overlapping page is not a second candidate, so
  // it must not spend the offer budget either: with room for one distinct
  // offer the census still saw every distinct offer and stays complete.
  const budgeted = await assessBullRoomCoverage(validCatalogue, reader, {
    maxOffers: 1,
  });
  expect(budgeted.rooms[0]?.status).toBe("qualified_offer");
  expect(budgeted.census?.complete).toBe(true);
  expect(budgeted.census?.used.maxOffers).toBe(1);
  // Zero or unknown capacity and paused listings do not reserve a candidate
  // identity. A later available observation still gets its qualification.
  for (const earlier of [
    { ...offer, available_slots: 0 },
    { ...offer, available_slots: null },
    { ...offer, card: { ...card, availability: "unavailable", unavailable_reason: "paused" } },
  ]) {
    const before = sampleReads;
    const scopedReader = { ...reader, page: async (_room: string, after: string) =>
      after === "" ? { offers: [earlier], next_cursor: "service.review" }
        : { offers: [offer], next_cursor: null } } as BullCoverageReader;
    const result = await assessBullRoomCoverage(validCatalogue, scopedReader);
    expect(result.rooms[0]?.qualified).toHaveLength(1);
    expect(sampleReads - before).toBe(1);
    if (earlier.available_slots === null) expect(result.census?.complete).toBe(false);
  }

});

it("does not spend the census budget scanning a room already withheld by its operator", async () => {
  const catalogue = {
    version: 1 as const,
    rooms: [
      validCatalogue.rooms[0],
      {
        ...validCatalogue.rooms[0],
        id: "room-beta",
        definition_hash: "sha256:" + "b".repeat(64),
      },
    ],
    native_targets: [],
  };
  const bindingReads: string[] = [];
  const reader: BullCoverageReader = {
    bindings: async (id) => {
      bindingReads.push(id);
      return [id];
    },
    page: async () => ({ offers: [], next_cursor: null }),
    acceptedQualification: async () => null,
    operatorWithheld: async (id) => id === "room-alpha",
  };
  // One binding read for the whole census: scanning the withheld room
  // first would leave the second room census_incomplete even though
  // every candidate found for the withheld room is suppressed anyway.
  const report = await assessBullRoomCoverage(catalogue, reader, {
    maxBindingReads: 1,
  });
  expect(report.rooms.map((room) => room.status)).toEqual([
    "operator_withheld",
    "no_available_offer",
  ]);
  expect(report.rooms[0]?.qualified).toEqual([]);
  expect(bindingReads).toEqual(["room-beta"]);
  expect(report.census?.used.maxBindingReads).toBe(1);
  // The withheld room was deliberately not scanned, so the aggregate
  // census still does not claim completeness.
  expect(report.census?.complete).toBe(false);
});
