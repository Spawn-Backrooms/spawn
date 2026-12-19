import { describe, expect, it } from "vitest";
import { readReleasePreview, type ReleasePreviewRequest } from "../../src/features/rooms/knowledgeReleasePreview";

const request: ReleasePreviewRequest = {
  source: { ownerId: "owner-1", projectId: "project-1", roomId: "room-1", roomRevision: 1 },
  catalogId: "catalog-1",
  offerId: "offer-1",
  recipient: { ownerId: "owner-2", projectId: "project-2" },
  mode: "accepted_knowledge",
  purpose: "derive",
  selection: [
    { selectionId: "knowledge-1", bindingDigest: "a".repeat(64) },
    { selectionId: "workflow-1", bindingDigest: "b".repeat(64) },
  ],
};

describe("readReleasePreview selection order", () => {
  it("accepts the same selection listed in the other order", () => {
    const preview = readReleasePreview(
      {
        request: { ...request, selection: [...request.selection].reverse() },
        manifestSha256: "c".repeat(64),
        expiresAt: 2_000,
        state: "preview_only",
        childState: "inactive",
      },
      request,
      1_000,
      3_000,
    );
    expect(preview.manifestSha256).toBe("c".repeat(64));
  });
});
