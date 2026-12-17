import { describe, expect, it } from "vitest";
import { DomainError } from "../src/common";
import { boundedBytes } from "../src/external-work/request-body";

function requestWithEncoding(encoding: string | null) {
  const headers = new Headers();
  if (encoding !== null) headers.set("content-encoding", encoding);
  return {
    headers,
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("{}"));
        controller.close();
      },
    }),
  } as unknown as Pick<Request, "headers" | "body">;
}

describe("boundedBytes content-encoding", () => {
  it("reads an identity-encoded body: identity is no transformation", async () => {
    for (const encoding of ["identity", "Identity", "identity, identity", " identity "]) {
      const bytes = await boundedBytes(requestWithEncoding(encoding), 16);
      expect(new TextDecoder().decode(bytes)).toBe("{}");
    }
  });

  it("still refuses a real content coding", async () => {
    for (const encoding of ["gzip", "identity, gzip", "gzip, identity", "identity,"]) {
      await expect(boundedBytes(requestWithEncoding(encoding), 16)).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof DomainError &&
          err.code === "ENCODED_BODY_REJECTED" &&
          err.status === 415,
      );
    }
  });
});
