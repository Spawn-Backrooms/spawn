import { describe, expect, it } from "vitest";
import { request, route } from "./owner-approved-outsource-fixture";
import { outsourceReceiverQuery } from "../src/core/owner-approved-outsource-receiver";

const query = (model_selection_id?: string) => ({
  selection: {
    service_id: route.service_id,
    service_hash: route.service_hash,
    ...(model_selection_id === undefined ? {} : { model_selection_id }),
  },
  capability: request.capability,
});

describe("outsource receiver model_selection_id", () => {
  it("rejects a model selection of only blank-rendering code points", () => {
    for (const blank of ["  ", "\uE000", "\uFDD0", "\u2800", "\u0085", "\u0301"])
      expect(
        outsourceReceiverQuery.safeParse(query(blank)).success,
        JSON.stringify(blank),
      ).toBe(false);
  });

  it("accepts an absent or visible model selection", () => {
    expect(outsourceReceiverQuery.safeParse(query()).success).toBe(true);
    expect(outsourceReceiverQuery.safeParse(query("model-1")).success).toBe(
      true,
    );
  });
});
