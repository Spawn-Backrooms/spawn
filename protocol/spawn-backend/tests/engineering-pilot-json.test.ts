import { describe, expect, it } from "vitest";
import { engineeringPilot } from "../src/external-work/engineering-pilot";

const seat = (owner: string, client: string, installation: string) => ({
  owner_id: owner,
  project_id: "project_1",
  room_id: "room_1",
  client_id: client,
  installation_id: installation,
});
const config = {
  expires_at_ms: Date.now() + 3_600_000,
  coordinator: seat("owner_1", "client_1", "install_1"),
  executor: seat("owner_2", "client_2", "install_2"),
  reviewer: seat("owner_1", "client_3", "install_3"),
};
const env = (json: string) => ({
  EXTERNAL_ENGINEERING_PILOT_JSON: json,
  EXTERNAL_WORK_ENABLED: "true",
  EXTERNAL_CONNECTIONS_ENABLED: "true",
  EXTERNAL_OAUTH_ENABLED: "true",
});

describe("engineeringPilot operator configuration", () => {
  it("admits a well-formed unexpired pilot configuration", () => {
    expect(engineeringPilot(env(JSON.stringify(config)))?.expires_at_ms).toBe(
      config.expires_at_ms,
    );
  });

  it("a duplicated expires_at_ms admits nobody instead of collapsing last-wins", () => {
    const duplicated = `{"expires_at_ms":1,` + JSON.stringify(config).slice(1);
    expect(engineeringPilot(env(duplicated))).toBeUndefined();
  });

  it("a duplicated coordinator seat admits nobody", () => {
    const body = JSON.stringify(config);
    const duplicated = body.replace(
      '"coordinator":',
      `"coordinator":${JSON.stringify(seat("owner_9", "client_9", "install_9"))},"coordinator":`,
    );
    expect(engineeringPilot(env(duplicated))).toBeUndefined();
  });
});
