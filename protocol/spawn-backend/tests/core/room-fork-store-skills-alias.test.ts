import { describe, expect, it } from "vitest";
import {
  saveRoomSkills,
  type RoomForkStoragePort,
} from "../../src/core/room-fork-store";
import type { RoomSkills } from "../../src/core/room-skills";

describe("saveRoomSkills", () => {
  it("does not alias the caller's skills manifest", () => {
    const room = {
      room_id: "room_1",
      visibility: "private",
      owner_id: "owner_1",
    } as never;
    const host = {
      principal: {
        owner_id: "owner_1",
        project_id: "project_1",
        wallet_public_key: "wallet_1",
      },
      checked: () => room,
      changed: (saved: unknown) => saved,
    } as unknown as RoomForkStoragePort;
    const skills: RoomSkills = {
      skills: [
        {
          skill_id: "research",
          version: 1,
          dependency_digests: [],
          instructions: "Cite sources.",
        },
      ],
      stage_instructions: { draft: "Draft first." },
      local_capability_tags: ["research"],
      skills_manifest_sha256: "a".repeat(64),
    };

    const saved = saveRoomSkills(host, "room_1", 3, skills) as unknown as RoomSkills;

    skills.skills[0]!.instructions = "Changed after save.";
    skills.skills.push({
      skill_id: "late",
      version: 1,
      dependency_digests: [],
      instructions: "Added after save.",
    });
    skills.stage_instructions.draft = "Changed after save.";
    skills.local_capability_tags.push("late");

    expect(saved.skills).toEqual([
      {
        skill_id: "research",
        version: 1,
        dependency_digests: [],
        instructions: "Cite sources.",
      },
    ]);
    expect(saved.stage_instructions).toEqual({ draft: "Draft first." });
    expect(saved.local_capability_tags).toEqual(["research"]);
  });
});
