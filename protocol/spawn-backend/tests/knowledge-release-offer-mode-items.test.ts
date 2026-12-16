import { describe, expect, it } from "vitest";
import {
  makeReleasePreviewRequest,
  readReleaseCatalog,
  type ReleaseSource,
} from "../../src/features/rooms/knowledgeReleasePreview";

const SOURCE: ReleaseSource = {
  ownerId: "owner-1",
  projectId: "project-1",
  roomId: "room-1",
  roomRevision: 1,
};

function catalog(mode: "accepted_knowledge" | "team_workflow", kind: string) {
  return {
    source: SOURCE,
    catalogId: "catalog-1",
    expiresAt: 2_000,
    offers: [
      {
        offerId: "offer-1",
        recipient: { ownerId: "owner-2", projectId: "project-2", label: "Team B" },
        mode,
        purpose: "derive" as const,
        items: [
          {
            selectionId: "item-1",
            kind,
            label: "Item",
            revision: "rev-1",
            bindingDigest: "a".repeat(64),
            dependencies: [],
            ...(kind === "workflow"
              ? { libraryId: "lib-1", definitionHash: "sha256:" + "b".repeat(64) }
              : {}),
          },
        ],
      },
    ],
  };
}

describe("knowledge release offer mode items", () => {
  it("refuses an offer whose items can never satisfy its mode", () => {
    // makeReleasePreviewRequest requires a knowledge item for
    // accepted_knowledge and a workflow/agent_definition item for
    // team_workflow, so an offer listing neither is a dead offer: every
    // selection from it fails. Refuse it when the catalog is read, like
    // the existing team_workflow knowledge-item refusal, instead of
    // presenting an offer no preview request can ever use.
    expect(() =>
      readReleaseCatalog(catalog("accepted_knowledge", "asset"), SOURCE, 1_000),
    ).toThrow(/Release preview is unavailable/);
    expect(() =>
      readReleaseCatalog(catalog("team_workflow", "asset"), SOURCE, 1_000),
    ).toThrow(/Release preview is unavailable/);
  });

  it("still accepts offers carrying an item their mode can select", () => {
    for (const [mode, kind] of [
      ["accepted_knowledge", "knowledge"],
      ["team_workflow", "workflow"],
      ["team_workflow", "agent_definition"],
    ] as const) {
      const read = readReleaseCatalog(catalog(mode, kind), SOURCE, 1_000);
      expect(
        makeReleasePreviewRequest(read, "offer-1", ["item-1"], 1_000).mode,
      ).toBe(mode);
    }
  });
});
