import { describe, expect, it } from "vitest";
import {
  ImmutableMediaExporter,
  SocialMediaError,
  type OwnedMediaPort,
  type SocialMediaBucket,
} from "../src/social/media-export";

// Zero-width space + Braille blank + Hangul filler: non-empty, trim-stable,
// no C0/C1 controls, yet renders as nothing and names no owner or artifact.
const BLANK = "\u200b\u2800\u3164";
const SHA = "sha256:" + "a".repeat(64);
const RETAIN_UNTIL_MS = 1_800_000_000_000;

function exporter() {
  const calls: string[] = [];
  const bucket: SocialMediaBucket = {
    async head() {
      calls.push("head");
      return null;
    },
    async get() {
      calls.push("get");
      return null;
    },
    async put() {
      calls.push("put");
      return null;
    },
  };
  const reader: OwnedMediaPort = {
    async read() {
      calls.push("read");
      throw new SocialMediaError("SOCIAL_MEDIA_SOURCE_UNAVAILABLE", 503);
    },
  };
  return {
    calls,
    media: new ImmutableMediaExporter({
      reader,
      bucket,
      origin: "https://media.example",
      now: () => 1_700_000_000_000,
    }),
  };
}

describe("social media export blank-rendering identifiers", () => {
  it("refuses a blank-rendering scope before reading the source", async () => {
    const { calls, media } = exporter();
    await expect(
      media.prepare(
        { owner_id: BLANK, project_id: "project" },
        { artifact_id: "artifact", content_sha256: SHA },
        RETAIN_UNTIL_MS,
      ),
    ).rejects.toMatchObject({ code: "SOCIAL_MEDIA_SCOPE_INVALID", status: 403 });
    await expect(
      media.prepare(
        { owner_id: "owner", project_id: BLANK },
        { artifact_id: "artifact", content_sha256: SHA },
        RETAIN_UNTIL_MS,
      ),
    ).rejects.toMatchObject({ code: "SOCIAL_MEDIA_SCOPE_INVALID", status: 403 });
    expect(calls).toEqual([]);
  });

  it("refuses blank-rendering artifact and room pin identifiers", async () => {
    const { calls, media } = exporter();
    const scope = { owner_id: "owner", project_id: "project" };
    await expect(
      media.prepare(scope, { artifact_id: BLANK, content_sha256: SHA }, RETAIN_UNTIL_MS),
    ).rejects.toMatchObject({ code: "SOCIAL_MEDIA_ARTIFACT_INVALID" });
    await expect(
      media.prepare(
        scope,
        {
          artifact_id: "artifact",
          content_sha256: SHA,
          room_id: BLANK,
          room_artifact_id: "room-artifact",
          room_revision: 1,
          room_content_hash: SHA,
        },
        RETAIN_UNTIL_MS,
      ),
    ).rejects.toMatchObject({ code: "SOCIAL_MEDIA_ROOM_PIN_REQUIRED" });
    expect(calls).toEqual([]);
  });

  it("still accepts visible identifiers, including shaping marks on a base", async () => {
    const { calls, media } = exporter();
    // The reader stub refuses, which proves the visible scope and artifact
    // identifiers passed identity checks and reached the source read.
    await expect(
      media.prepare(
        { owner_id: "owner", project_id: "project" },
        { artifact_id: "artifact", content_sha256: SHA },
        RETAIN_UNTIL_MS,
      ),
    ).rejects.toMatchObject({ code: "SOCIAL_MEDIA_SOURCE_UNAVAILABLE" });
    expect(calls).toEqual(["read"]);
  });
});
