import { describe, expect, it } from "vitest";
import {
  memeLookCatalogue,
  retainedMemeLookCatalogue,
} from "../../src/api/memeLookSchemas";

const catalogueWith = (name: string, alt: string) => ({
  schema: "spawn.meme-looks.v1",
  default_look_ids: ["deep_fried"],
  looks: [
    {
      look_id: "deep_fried",
      name,
      prompt: "Deep fry the subject.",
      products: ["meme_pack"],
      sample: {
        url: "/meme-looks/deep-fried.png",
        alt,
        provenance: "curated",
      },
    },
  ],
});

describe("retained meme look legacy labels past the length limit", () => {
  it("cleans a bidi-padded legacy name/alt down instead of stranding the room", () => {
    const parsed = retainedMemeLookCatalogue.parse(
      catalogueWith(
        "Deep fried" + "\u202e".repeat(30),
        "A cat" + "\u202e".repeat(170),
      ),
    );
    expect(parsed.looks[0].name).toBe("Deep fried");
    expect(parsed.looks[0].sample?.alt).toBe("A cat");
  });

  it("falls back for a legacy name made only of blank-rendering characters", () => {
    const parsed = retainedMemeLookCatalogue.parse(
      catalogueWith("\u200b".repeat(40), "A cat"),
    );
    expect(parsed.looks[0].name).toBe("Untitled look");
  });

  it("still rejects a healthy overlong label on read and on write", () => {
    const overlong = catalogueWith("x".repeat(40), "A cat");
    expect(() => retainedMemeLookCatalogue.parse(overlong)).toThrow();
    expect(() => memeLookCatalogue.parse(overlong)).toThrow();
  });

  it("still rejects bidi padding on write", () => {
    expect(() =>
      memeLookCatalogue.parse(
        catalogueWith("Deep fried" + "\u202e".repeat(30), "A cat"),
      ),
    ).toThrow();
  });
});
