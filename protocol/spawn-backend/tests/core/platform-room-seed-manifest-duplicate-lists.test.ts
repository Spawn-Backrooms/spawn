import { describe, expect, it } from "vitest";
import catalogue from "../../../catalogue/backroom-manifests.v1.json";
import {
  parseBackroomCatalogue,
  sha256Hex,
  skillDependencyDigests,
} from "../../src/core/platform-room-seed-manifest";

// Repin every digest the change touches, so only the duplicated entry
// itself can refuse the catalogue.
function repin(manifest: any) {
  for (const skill of manifest.skills) {
    const offer = manifest.services.find(
      (s: any) => s.service_id === skill.service_id,
    );
    skill.dependency_digests = skillDependencyDigests(manifest, offer);
  }
  const { manifest_sha256: _old, ...body } = manifest;
  manifest.manifest_sha256 = sha256Hex(body);
}

describe("backroom catalogue duty and output lists", () => {
  it("accepts the published catalogue", () => {
    expect(() => parseBackroomCatalogue(catalogue)).not.toThrow();
  });

  it("refuses a custodian duty listed twice, even repinned", () => {
    const changed = structuredClone(catalogue) as any;
    const manifest = changed.manifests[0];
    manifest.custodian.duties.push(manifest.custodian.duties[0]);
    repin(manifest);
    expect(() => parseBackroomCatalogue(changed)).toThrow(
      "INVALID_BACKROOM_MANIFEST",
    );
  });

  it("refuses a service output listed twice, even repinned", () => {
    const changed = structuredClone(catalogue) as any;
    const manifest = changed.manifests[0];
    const outputs = manifest.services[0].permitted_outputs_and_rights.outputs;
    outputs.push(outputs[0]);
    repin(manifest);
    expect(() => parseBackroomCatalogue(changed)).toThrow(
      "INVALID_BACKROOM_MANIFEST",
    );
  });
});
