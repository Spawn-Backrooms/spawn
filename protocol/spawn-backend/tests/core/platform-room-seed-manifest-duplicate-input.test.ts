import { describe, expect, it } from "vitest";
import catalogue from "../../../catalogue/backroom-manifests.v1.json";
import {
  parseBackroomCatalogue,
  sha256Hex,
  skillDependencyDigests,
} from "../../src/core/platform-room-seed-manifest";

describe("backroom catalogue stage inputs", () => {
  it("refuses one predecessor named twice, even repinned", () => {
    const changed = structuredClone(catalogue) as any;
    const manifest = changed.manifests.find(
      (m: any) => m.native_stages.length > 1,
    );
    const [first, second] = manifest.native_stages;
    second.inputStepIds = [first.id, first.id];
    // Repin every digest the change touches, so only the duplicated
    // input itself can refuse the catalogue.
    for (const skill of manifest.skills) {
      const offer = manifest.services.find(
        (s: any) => s.service_id === skill.service_id,
      );
      skill.dependency_digests = skillDependencyDigests(manifest, offer);
    }
    const { manifest_sha256: _old, ...body } = manifest;
    manifest.manifest_sha256 = sha256Hex(body);
    expect(() => parseBackroomCatalogue(changed)).toThrow(
      "INVALID_BACKROOM_STAGE",
    );
  });
});
