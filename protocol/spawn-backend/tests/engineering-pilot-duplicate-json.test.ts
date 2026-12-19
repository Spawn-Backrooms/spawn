import { describe, expect, it } from "vitest";
import { engineeringPilot } from "../src/external-work/engineering-pilot";

const seat = (owner: string, client: string, installation?: string) => ({
  owner_id: owner, project_id: "project-1", room_id: "room-1", client_id: client,
  ...(installation ? { installation_id: installation } : {}),
});
const policy = (expires: number) => ({
  expires_at_ms: expires,
  coordinator: seat("owner-a", "client-1", "install-1"),
  executor: seat("owner-b", "client-2"),
  reviewer: seat("owner-a", "client-3"),
});
const env = (json: string) => ({
  EXTERNAL_ENGINEERING_PILOT_JSON: json,
  EXTERNAL_WORK_ENABLED: "true",
  EXTERNAL_CONNECTIONS_ENABLED: "true",
  EXTERNAL_OAUTH_ENABLED: "true",
});

describe("engineering pilot configuration", () => {
  it("admits a well-formed unexpired policy", () => {
    const future = Date.now() + 60_000;
    expect(engineeringPilot(env(JSON.stringify(policy(future))))?.expires_at_ms).toBe(future);
  });

  it("a duplicated expires_at_ms admits nobody, whichever spelling is last", () => {
    const future = Date.now() + 60_000;
    const raw = JSON.stringify(policy(future));
    const duplicated = raw.replace(
      `"expires_at_ms":${future}`, `"expires_at_ms":1,"expires_at_ms":${future}`);
    expect(duplicated).not.toBe(raw);
    expect(engineeringPilot(env(duplicated))).toBeUndefined();
  });

  it("a duplicated seat field admits nobody", () => {
    const future = Date.now() + 60_000;
    const raw = JSON.stringify(policy(future));
    const duplicated = raw.replace(
      '"owner_id":"owner-b"', '"owner_id":"owner-a","owner_id":"owner-b"');
    expect(duplicated).not.toBe(raw);
    expect(engineeringPilot(env(duplicated))).toBeUndefined();
  });
});
