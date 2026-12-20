import { describe, expect, it } from "vitest";
import { roomCreateNameSchema } from "../../src/core/room-fork-store";

describe("room create name spoofing characters", () => {
  it("accepts visible names, trimming padding trim() already removes", () => {
    expect(roomCreateNameSchema.parse("  Research Room  ")).toBe("Research Room");
    expect(roomCreateNameSchema.parse("\n  Research Room \t")).toBe("Research Room");
    // Marks on a base character and astral characters stay valid.
    expect(roomCreateNameSchema.safeParse("Cafe\u0301").success).toBe(true);
    expect(roomCreateNameSchema.safeParse("Room \u{1F600}").success).toBe(true);
    expect(roomCreateNameSchema.safeParse("Room \uD83D\uDE00").success).toBe(true);
  });

  it("refuses lone surrogates, which UTF-8 storage would collapse to U+FFFD", () => {
    for (const name of ["Room \ud800", "Room \udc00", "\ud800", "Room \ud83d x"]) {
      expect(roomCreateNameSchema.safeParse(name).success, JSON.stringify(name)).toBe(false);
    }
  });

  it("refuses embedded controls, separators and bidi overrides", () => {
    const spoofed = [
      "Room\u202Eevil", // RIGHT-TO-LEFT OVERRIDE reorders the rendered name
      "Room\nName",
      "Room\tName",
      "Room\u0007Name", // BEL
      "Room\u0085Name", // NEL (C1)
      "Room\u2028Name", // LINE SEPARATOR
      "Room\u2029Name", // PARAGRAPH SEPARATOR
      "Room\u2066Name", // LEFT-TO-RIGHT ISOLATE
      "Room\u001b[31mName", // ESC
    ];
    for (const name of spoofed) {
      expect(roomCreateNameSchema.safeParse(name).success, JSON.stringify(name)).toBe(false);
    }
  });
});
