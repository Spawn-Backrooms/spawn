import { describe, expect, it } from "vitest";
import {
  buildCommit,
  buildPackfile,
  buildTree,
  gitObjectSha,
  parseCommitTree,
  parseTree,
  unpackPackfile,
} from "../src/git-http";

const enc = new TextEncoder();
const dec = new TextDecoder();

describe("Git Smart-HTTP packfile round-trip", () => {
  it("packs and unpacks blob, tree, and commit objects with exact SHA-1 hashes", () => {
    const blob = enc.encode("export const x=1\n");
    const blobSha = gitObjectSha("blob", blob);
    const tree = buildTree([{ mode: "100644", name: "x.js", sha: blobSha }]);
    const treeSha = gitObjectSha("tree", tree);
    const commit = buildCommit(treeSha, "0".repeat(40), "sync: add x.js", 1700000000);
    const commitSha = gitObjectSha("commit", commit);

    const pack = buildPackfile([
      { type: "blob", data: blob },
      { type: "tree", data: tree },
      { type: "commit", data: commit },
    ]);
    const unpacked = unpackPackfile(pack);

    expect(unpacked.size).toBe(3);
    expect(dec.decode(unpacked.get(blobSha)!.data)).toBe("export const x=1\n");
    expect(parseTree(unpacked.get(treeSha)!.data)).toEqual([{ mode: "100644", name: "x.js", sha: blobSha }]);
    expect(parseCommitTree(unpacked.get(commitSha)!.data)).toBe(treeSha);
  });
});

describe("Git tree serialization", () => {
  it("sorts entry names by UTF-8 bytes and compares directories with a trailing slash", () => {
    const blobSha = gitObjectSha("blob", enc.encode("contents"));
    const emptyTreeSha = gitObjectSha("tree", new Uint8Array());
    const fullwidthA = "\uFF21";
    const herb = "\u{1F33F}";

    const tree = buildTree([
      { mode: "100644", name: herb, sha: blobSha },
      { mode: "100644", name: "yard0", sha: blobSha },
      { mode: "40000", name: "yard", sha: emptyTreeSha },
      { mode: "100644", name: fullwidthA, sha: blobSha },
      { mode: "100644", name: "yard.js", sha: blobSha },
    ]);

    expect(parseTree(tree).map(({ name }) => name)).toEqual([
      "yard.js",
      "yard",
      "yard0",
      fullwidthA,
      herb,
    ]);
  });
});
