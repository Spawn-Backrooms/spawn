import { assert, DomainError, parseCommissioningJson } from "../common";
import { boundedBytes, isJsonMediaType } from "../external-work/request-body";

// Hardened JSON wrapper composed with the public package's byte reader: like the
// agent-conversation reader, duplicate members, a BOM and lone surrogates are refused
// instead of silently keeping the last value or decoding them away.
export async function jsonBody(request: Request) {
  assert(
    isJsonMediaType(request.headers.get("content-type")),
    "JSON_REQUIRED",
    415,
  );
  try {
    return parseCommissioningJson(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        await boundedBytes(request, 65536),
      ),
    );
  } catch (cause) {
    if (cause instanceof DomainError && cause.code !== "INVALID_JSON") throw cause;
    throw new DomainError("INVALID_JSON", 422);
  }
}
