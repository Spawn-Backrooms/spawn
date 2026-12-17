import { expect, it } from "vitest";
import { hash } from "../src/common";
import {
  assessBullRoomCoverage,
  type BullCoverageReader,
} from "../src/external-work/bull-room-coverage";

const catalogue = {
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

function fixture(cardOverrides: Record<string, unknown> = {}, offerOverrides: Record<string, unknown> = {}) {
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
    ...cardOverrides,
  };
  const qualification = {
    schema: "bull_service_qualification.v1" as const,
    definition_hash: catalogue.rooms[0].definition_hash,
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
    ...offerOverrides,
  };
  const reader = {
    bindings: async () => [String(card.room_id)],
    page: async () => ({ offers: [offer], next_cursor: null }),
    acceptedQualification: async () => qualification,
  } as unknown as BullCoverageReader;
  return reader;
}

it("qualifies a visible discovery offer", async () => {
  const report = await assessBullRoomCoverage(catalogue, fixture());
  expect(report.rooms[0]?.status).toBe("qualified_offer");
  expect(report.rooms[0]?.qualified[0]?.service_id).toBe("service.review");
});

it("refuses a qualified offer whose service or room identity renders blank", async () => {
  // The catalogue side already refuses blank-rendering ids, but a discovery
  // page could still name the qualified service (or its room) with only
  // zero-width / whitespace text, leaving a qualified reference a reviewer
  // cannot read or act on. That is a corrupt discovery response, like the
  // availability/slots/currency checks beside it.
  for (const blank of ["", "   ", "\u200b", "\u2800"]) {
    await expect(
      assessBullRoomCoverage(catalogue, fixture({ service_id: blank })),
    ).rejects.toThrow("Invalid Bull discovery response");
    await expect(
      assessBullRoomCoverage(catalogue, fixture({ room_id: blank })),
    ).rejects.toThrow("Invalid Bull discovery response");
  }
});

it("refuses a qualified offer with a blank-rendering service revision or reviewer", async () => {
  for (const blank of ["", "   ", "\u200b"]) {
    await expect(
      assessBullRoomCoverage(catalogue, fixture({}, { service_revision: blank })),
    ).rejects.toThrow("Invalid Bull discovery response");
    await expect(
      assessBullRoomCoverage(catalogue, fixture({}, { reviewer_id: blank })),
    ).rejects.toThrow("Invalid Bull discovery response");
    await expect(
      assessBullRoomCoverage(catalogue, fixture({}, { qualification_evidence_hash: blank })),
    ).rejects.toThrow("Invalid Bull discovery response");
  }
});

it("skips a paused installed offer with an invisible installation ID", async () => {
  // An unavailable installed offer is skipped like a full provider, so its
  // blank-rendering room_id must not abort the census before that skip when
  // another offer for the template qualifies. Visibility is enforced on
  // available offers in the shared validation block after the skip.
  const publicReader = fixture() as unknown as {
    page: (id: string, after: string) => Promise<{ offers: Record<string, unknown>[] }>;
    acceptedQualification: () => Promise<unknown>;
  };
  const { offers: [offer] } = await publicReader.page("room-alpha", "");
  const installed = {
    ...offer!,
    target_template_id: "room-alpha",
    room_id: "install-1",
    room_source: "materialized_blueprint",
    definition_hash: catalogue.rooms[0].definition_hash,
    enrollment_revision: hash("enrollment"),
  };
  const paused = {
    ...installed,
    room_id: "\u200b",
    card: { ...(offer!.card as Record<string, unknown>), availability: "unavailable" },
  };
  const reader = {
    discover: async () => ({ offers: [paused, installed], next_cursor: null }),
    acceptedQualification: publicReader.acceptedQualification,
  } as unknown as BullCoverageReader;
  const report = await assessBullRoomCoverage(catalogue, reader);
  expect(report.rooms[0]?.status).toBe("qualified_offer");
  expect(report.rooms[0]?.qualified[0]?.room_id).toBe("install-1");
});
