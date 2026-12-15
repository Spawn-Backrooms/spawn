import { DomainError, id, publicErrorFields } from "./common";
import { boundedBytes, isJsonMediaType } from "./external-work/request-body";
export function success(
  data: unknown,
  status = 200,
  headers: HeadersInit = {},
): Response {
  return Response.json(
    { data, request_id: id("request") },
    { status, headers: { "cache-control": "no-store", ...headers } },
  );
}
export function failure(e: unknown): Response {
  const d =
    e instanceof DomainError ? e : new DomainError("INTERNAL_ERROR", 500, true);
  return Response.json(
    {
      error: { code: d.code, message: d.message, retryable: d.retryable, ...publicErrorFields(d) },
      request_id: id("request"),
    },
    { status: d.status, headers: { "cache-control": "no-store" } },
  );
}
export async function jsonBody(request: Request): Promise<unknown> {
  if (!isJsonMediaType(request.headers.get("content-type")))
    throw new DomainError("JSON_REQUIRED", 415);
  try {
    // Read through the bounded reader the rest of the backend uses: the cap
    // trips while streaming instead of after request.text() has already
    // materialised an unbounded body, and strict UTF-8 decoding refuses
    // bytes that text() would silently repair with U+FFFD inside a string.
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        await boundedBytes(request, 131072),
      ),
    );
  } catch (cause) {
    if (cause instanceof DomainError) {
      if (cause.code === "EXTERNAL_BODY_TOO_LARGE")
        throw new DomainError("BODY_TOO_LARGE", 413);
      throw cause;
    }
    throw new DomainError("INVALID_JSON", 400);
  }
}
