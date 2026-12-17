import { describe, expect, it } from "vitest";
import { projectContentFormat } from "../src/model-diagnostics";

describe("projectContentFormat fence variants", () => {
  it("reads a tilde fence as fenced_json", () => {
    expect(projectContentFormat("~~~json\n{\"ok\":true}\n~~~").response_content_wrapper).toBe("fenced_json");
  });
  it("reads a longer backtick fence as fenced_json", () => {
    expect(projectContentFormat("````json\n{\"ok\":true}\n````").response_content_wrapper).toBe("fenced_json");
  });
  it("reads an empty fenced block as fenced_json", () => {
    expect(projectContentFormat("```json\n```").response_content_wrapper).toBe("fenced_json");
  });
  it("still reads a mismatched closing fence as other", () => {
    expect(projectContentFormat("~~~json\n{\"ok\":true}\n```").response_content_wrapper).toBe("other");
  });
  it("still reads the standard fence as fenced_json", () => {
    expect(projectContentFormat("```json\n{\"ok\":true}\n```").response_content_wrapper).toBe("fenced_json");
  });
});
