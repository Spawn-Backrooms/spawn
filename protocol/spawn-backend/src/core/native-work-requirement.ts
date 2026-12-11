import { z } from "zod";

/** Routing advertises only currently implemented service outputs. In particular,
 * a coding room is not a shell, and supplied-source research is not web search. */
export const roomRoutingCapability = z.enum([
  "research.cited_findings",
  "coding.diff_review",
  "art.image_generate",
  "art.pixel_grid",
  "video.render",
]);
export type RoomRoutingCapability = z.infer<typeof roomRoutingCapability>;

/** The capabilities a work decision may name: exactly what its prompt and
 * strict response schema offer the model, so the validator neither rejects a
 * conforming answer nor accepts a value the model was never given. */
export const workDecisionCapabilities = [
  "research.cited_findings",
  "coding.diff_review",
  "art.image_generate",
  "video.render",
] as const;
export type WorkDecisionCapability = (typeof workDecisionCapabilities)[number];
// Chars that render as nothing but are not whitespace, so trim() does not
// strip them: Default_Ignorable_Code_Point covers the Hangul fillers
// (U+115F/U+1160/U+3164/U+FFA0) and the joiners (U+200C/U+200D); U+2800
// (Braille blank) is not in that property and is listed explicitly. The
// assessment is shown to the owner in a work-decision quote, so it must
// contain visible text -- the same guard memeLookSchemas.ts enforces.
const BLANK_RENDERING = /[\p{Default_Ignorable_Code_Point}\u2800\p{White_Space}]/gu;
export const hasVisibleText = (value: string) =>
    value.replace(BLANK_RENDERING, "").trim().length > 0;
const visibleText = (max: number) =>
    z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(hasVisibleText, "Must contain visible text");

/** Model-authored requirement analysis, never authority or factual readiness. */
export const nativeWorkRequirementAnalysis = z
  .object({
    // The advertised strict schema is {type:"array", maxItems:4, items:{enum}}
    // without uniqueItems, so a repeated capability is a conforming answer.
    required_capabilities: z.array(z.enum(workDecisionCapabilities)).max(4),
    unmet_requirements: z.array(visibleText(512)).max(6),
    requires_additional_authority: z.boolean(),
    rationale: visibleText(1024),
  })
  .strict();
export type NativeWorkRequirementAnalysis = z.infer<
  typeof nativeWorkRequirementAnalysis
>;

/** Versioned external-tool port (Monid program M01, Spawn issue #1122).
 * Additive: retained v1 native work requirements keep their exact meaning
 * and are never reinterpreted as external-tool requests. A port names the
 * room/stage/revision and the exact request digest; it carries no authority
 * by itself — executability still needs a qualified route plus an enabled
 * room binding (see agents/backroom-runtime/src/monid-contracts.ts). */
export const monidExternalToolPortVersion =
  "spawn.monid-external-tool-port.v1" as const;
export const monidExternalToolPortVersions = [
  monidExternalToolPortVersion,
] as const;

const externalToolPortDigest = z
  .string()
  .regex(/^sha256:[a-f0-9]{64}$/);
const externalToolPortId = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/);

export const externalToolPort = z
  .object({
    version: z.literal(monidExternalToolPortVersion),
    port_id: externalToolPortId,
    room_id: externalToolPortId,
    stage_id: externalToolPortId,
    workflow_revision: externalToolPortDigest,
    requested_version: z.string().min(1).max(128),
    supported_versions: z.array(z.string().min(1).max(128)).min(1).max(8),
    request_digest: externalToolPortDigest,
  })
  .strict();
export type ExternalToolPort = z.infer<typeof externalToolPort>;

/** Negotiate the external-tool port version: accept only a version both sides
 * support and this code knows. Anything else fails explicitly instead of
 * falling back silently to a different contract, and an unknown version can
 * never be "negotiated" into acceptance. */
export function negotiateExternalToolPortVersion(
  supportedVersions: readonly string[],
  requestedVersion: string,
): string {
  if (
    !(monidExternalToolPortVersions as readonly string[]).includes(requestedVersion) ||
    !supportedVersions.includes(requestedVersion)
  ) {
    throw new Error("MONID_EXTERNAL_TOOL_PORT_VERSION_NOT_SUPPORTED");
  }
  return requestedVersion;
}

/** A retained v1 native work requirement analysis is not an external-tool
 * port: it carries no port version at all, so it must never be read as one.
 * The guard validates the whole port shape, not just the version field, so
 * a bare `{ version }` object never narrows to a fully-typed port. */
export function isExternalToolPort(value: unknown): value is ExternalToolPort {
  return externalToolPort.safeParse(value).success;
}
