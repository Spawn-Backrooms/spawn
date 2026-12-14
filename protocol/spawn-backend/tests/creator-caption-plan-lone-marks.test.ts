import { describe, expect, it } from "vitest";
import { creatorClipNode, creatorPlanCommand } from "../../src/api/creatorPipelineSchemas";
const clip = (text: string) => ({ node_id: "clip_1", kind: "render_clip" as const,
  source: { kind: "node" as const, node_id: "gen_1" }, in_ms: 0, out_ms: 5000,
  aspect: "16:9" as const, crop: { x: 0, y: 0, width: 1, height: 1 },
  captions: [{ from_ms: 0, to_ms: 1000, text }], audio: "source" as const });
describe("creator caption and plan prompt lone combining marks", () => {
  it("refuses a caption text or plan prompt of only lone marks", () => {
    for (const v of ["\u0301", "\u20d0", "\u0301\u20d0"]) {
      expect(creatorClipNode.safeParse(clip(v)).success).toBe(false);
      expect(creatorPlanCommand.safeParse({ expected_revision: 1, prompt: v }).success).toBe(false);
    }
  });
  it("keeps marks on a visible base and spacing marks", () => {
    for (const v of ["Cafe\u0301 caption", "\u0903", "Hello"]) {
      expect(creatorClipNode.safeParse(clip(v)).success).toBe(true);
      expect(creatorPlanCommand.safeParse({ expected_revision: 1, prompt: v }).success).toBe(true);
    }
  });
});
