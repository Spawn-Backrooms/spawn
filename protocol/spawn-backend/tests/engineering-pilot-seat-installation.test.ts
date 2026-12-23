import { describe, expect, it } from "vitest";
import { engineeringPilot, matchesPilotSeat } from "../src/external-work/engineering-pilot";

const seat = (owner: string, client: string, installation?: string) => ({
  owner_id: owner,
  project_id: "project-1",
  room_id: `room-${client}`,
  client_id: client,
  ...(installation ? { installation_id: installation } : {}),
});

function envWith(executorInstallation?: string, reviewerInstallation?: string) {
  return {
    EXTERNAL_WORK_ENABLED: "true",
    EXTERNAL_CONNECTIONS_ENABLED: "true",
    EXTERNAL_OAUTH_ENABLED: "true",
    EXTERNAL_ENGINEERING_PILOT_JSON: JSON.stringify({
      expires_at_ms: Date.now() + 60_000,
      coordinator: seat("owner-a", "client-a", "install-a"),
      executor: seat("owner-b", "client-b", executorInstallation),
      reviewer: seat("owner-a", "client-c", reviewerInstallation),
    }),
  };
}

describe("engineering pilot seats", () => {
  it("admits a pilot whose seats all name their installation", () => {
    const pilot = engineeringPilot(envWith("install-b", "install-c"));
    expect(pilot).toBeDefined();
    expect(matchesPilotSeat(pilot?.executor, {
      owner_id: "owner-b", project_id: "project-1", installation_id: "install-b",
    })).toBe(true);
  });

  it("admits nobody when the executor seat names no installation", () => {
    expect(engineeringPilot(envWith(undefined, "install-c"))).toBeUndefined();
  });

  it("admits nobody when the reviewer seat names no installation", () => {
    expect(engineeringPilot(envWith("install-b", undefined))).toBeUndefined();
  });
});
