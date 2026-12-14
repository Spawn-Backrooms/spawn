import { describe, expect, it } from "vitest";
import { projectContentFormat } from "../src/model-diagnostics";

describe("projectContentFormat indented JSON fence", () => {
  it("reads a fence indented up to three spaces as fenced_json", () => {
    expect(projectContentFormat("  ```json\n{\"ok\":true}\n  ```").response_content_wrapper).toBe("fenced_json");
  });
  it("still reads a four-space indent as other (an indented code block, not a fence)", () => {
    expect(projectContentFormat("    ```json\n{\"ok\":true}\n    ```").response_content_wrapper).toBe("other");
  });
});
