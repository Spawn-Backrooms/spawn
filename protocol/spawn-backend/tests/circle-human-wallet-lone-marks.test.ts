import { describe, expect, it } from "vitest";
import {
  CircleHumanWalletProvisioning,
  type CircleHumanWalletHost,
} from "../src/external-work/circle-human-wallet";
import { TestSql } from "./sql";

const storeWithSessionRef = (sessionRef: string) => {
  const sql = new TestSql();
  const host: CircleHumanWalletHost<string> = {
    resolve: () => ({
      ownerId: "owner-1",
      projectId: "project-1",
      providerAccountRef: "provider-app",
      sessionRef,
      setupApproved: true,
    }),
    apiKey: () => null,
    fetch: async () => {
      throw Error("unexpected fetch");
    },
  };
  return new CircleHumanWalletProvisioning(sql, (fn) => sql.transaction(fn), host);
};

describe("circle human wallet sessionRef visible text", () => {
  it("refuses a sessionRef of only lone combining marks", () => {
    for (const sessionRef of ["\u0301", "\u20d0", "\u0301\u20e3"]) {
      expect(() => storeWithSessionRef(sessionRef).status("subject")).toThrow(
        "CIRCLE_HUMAN_WALLET_AUTHORITY_REQUIRED",
      );
    }
  });

  it("keeps marks attached to a base character", () => {
    expect(storeWithSessionRef("Cafe\u0301-session").status("subject")).toBeNull();
    expect(storeWithSessionRef("1\u20e3-session").status("subject")).toBeNull();
  });
});
