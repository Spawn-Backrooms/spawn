import { describe, expect, it } from "vitest";
import { hasVisibleLabel as apiLabel } from "../../src/api/visibleText";
import { hasVisibleLabel as backendLabel } from "../src/common";

describe("visible labels need a base for an emoji modifier", () => {
  it("a lone skin-tone modifier is not a label in either copy", () => {
    expect(apiLabel("\u{1F3FD}")).toBe(false);
    expect(backendLabel("\u{1F3FD}\u{1F3FB}")).toBe(false);
  });
  it("a modifier on a base emoji still counts", () => {
    expect(apiLabel("\u{1F44B}\u{1F3FD}")).toBe(true);
    expect(backendLabel("Room \u{1F44B}\u{1F3FD}")).toBe(true);
  });
});
