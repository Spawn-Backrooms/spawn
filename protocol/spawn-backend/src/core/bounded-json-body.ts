import { assert, DomainError, parseCommissioningJson } from "../common";
import { boundedBytes, isJsonMediaType } from "../external-work/request-body";

// Native JSON wrapper composed with the public package's hardened byte reader.
export async function jsonBody(request: Request) {
  assert(
    isJsonMediaType(request.headers.get("content-type")),
    "JSON_REQUIRED",
    415,
  );
  try {
    // Same duplicate-key guard as the http.ts copy: JSON.parse would
    // silently keep the last of two same-named members.
    return parseCommissioningJson(
      new TextDecoder("utf-8", { fatal: true }).decode(
        await boundedBytes(request, 65536),
      ),
      65536,
    );
  } catch (cause) {
    if (cause instanceof DomainError && cause.code === "INVALID_JSON")
      throw new DomainError("INVALID_JSON", 422);
    if (cause instanceof DomainError) throw cause;
    throw new DomainError("INVALID_JSON", 422);
  }
}
