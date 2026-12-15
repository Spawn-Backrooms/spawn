import { DomainError, id, publicErrorFields } from "./common";
import { boundedBytes } from "./external-work/request-body";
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
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new DomainError("JSON_REQUIRED", 415);
  // Read through the bounded reader the sibling JSON body uses: text()
  // buffered the whole body before the size check, so the 128 KiB cap
  // refused only after an arbitrarily large body was already in memory.
  // The reader cancels the stream as soon as the cap is crossed. Keep
  // this route's error contract: oversize is BODY_TOO_LARGE, a missing
  // or malformed body is INVALID_JSON, and an encoded body stays refused.
  let raw: Uint8Array;
  try {
    raw = await boundedBytes(request, 131072);
  } catch (cause) {
    if (cause instanceof DomainError && cause.code === "EXTERNAL_BODY_TOO_LARGE")
      throw new DomainError("BODY_TOO_LARGE", 413);
    if (cause instanceof DomainError && cause.code === "ENCODED_BODY_REJECTED")
      throw cause;
    throw new DomainError("INVALID_JSON", 400);
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    throw new DomainError("INVALID_JSON", 400);
  }
}
