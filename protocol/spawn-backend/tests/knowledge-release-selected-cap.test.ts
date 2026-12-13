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

function makeCatalog() {
  return readReleaseCatalog(
    {
      source: SOURCE,
      catalogId: "catalog-1",
      expiresAt: 2_000,
      offers: [
        {
          offerId: "offer-1",
          recipient: {
            ownerId: "owner-2",
            projectId: "project-2",
            label: "Team B",
          },
          mode: "accepted_knowledge" as const,
          purpose: "derive" as const,
          items: [
            {
              selectionId: "know-1",
              kind: "knowledge" as const,
              label: "Accepted note",
              revision: "rev-1",
              bindingDigest: "a".repeat(64),
              dependencies: [],
            },
          ],
        },
      ],
    },
    SOURCE,
    1_000,
  );
}

describe("makeReleasePreviewRequest selected bound", () => {
  it("still builds a request from a valid selection", () => {
    const request = makeReleasePreviewRequest(
      makeCatalog(),
      "offer-1",
      ["know-1"],
      1_000,
    );
    expect(request.selection).toEqual([
      { selectionId: "know-1", bindingDigest: "a".repeat(64) },
    ]);
  });

  it("rejects an overlong selection by length, before cloning or scanning its elements", () => {
    // An offer carries at most 128 items and a preview request at most
    // 128 selections, so a longer selected list can never succeed. It
    // must be refused from its length alone: cloning/scanning first
    // makes the cost proportional to a caller-controlled array size.
    let reads = 0;
    const selected: string[] = [];
    for (let i = 0; i < 10_000; i++) {
      Object.defineProperty(selected, i, {
        enumerable: true,
        get() {
          reads++;
          return `know-${i}`;
        },
      });
    }
    expect(() =>
      makeReleasePreviewRequest(makeCatalog(), "offer-1", selected, 1_000),
    ).toThrow(/Release preview is unavailable/);
    expect(reads).toBe(0);
  });

  it("keeps the stable failure for revoked or throwing selections", () => {
    // Array.isArray throws a native TypeError on a revoked proxy, and a
    // hostile proxy can throw from its length trap; neither may escape
    // as-is instead of the stable release-preview failure.
    const revoked = Proxy.revocable(["know-1"], {});
    revoked.revoke();
    expect(() =>
      makeReleasePreviewRequest(
        makeCatalog(),
        "offer-1",
        revoked.proxy,
        1_000,
      ),
    ).toThrow(/Release preview is unavailable/);
    const throwingLength = new Proxy(["know-1"], {
      get(target, prop, receiver) {
        if (prop === "length") throw new Error("hostile length");
        return Reflect.get(target, prop, receiver);
      },
    });
    expect(() =>
      makeReleasePreviewRequest(makeCatalog(), "offer-1", throwingLength, 1_000),
    ).toThrow(/Release preview is unavailable/);
  });
});
