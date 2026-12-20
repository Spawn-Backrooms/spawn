import { z } from "zod";
import { assert, bytes, hasVisibleLabel, noSecrets } from "../common";
import type { Principal } from "../contracts";
import type { RoomCreateRequest, RoomWorkspace } from "../room-contracts";
import type { BackroomManifest } from "./platform-room-seed-manifest";
import { forkDependencies } from "./room-fork-manifest";
import { inheritedSkills, type RoomSkills } from "./room-skills";
import type { RoomLifecycleWorkspacePort } from "./room-lifecycle-ports";

// A created room name is a visible label: an embedded C0/C1 control,
// line/paragraph separator, or bidi embedding/override/isolate makes it
// render reordered or split wherever it is listed, and a lone surrogate
// is not a Unicode scalar value — UTF-8 storage rewrites it to U+FFFD,
// collapsing distinct names into one stored name. Refuse that set (the
// same refusal sibling label schemas apply) after trimming, so padding
// trim() already removes stays accepted; ordinary spaces, marks on a
// base character, and astral characters stay valid.
// String.prototype.isWellFormed is ES2024, outside this package's lib,
// so lone surrogates are refused with the regex the sibling guards use:
// a high surrogate not followed by a low one, or a low one not preceded
// by a high.
const NAME_SPOOF = /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u;

/** The native RoomStore name bound, including UTF-8 and secret checks. */
export const roomCreateNameSchema = z.string()
  .refine((value) => bytes(value) <= 400).refine(noSecrets)
  .trim().min(1).refine((value) => Array.from(value).length <= 100)
  .refine(hasVisibleLabel, "Must contain visible text");
  .refine(
    (value) => !NAME_SPOOF.test(value) && !LONE_SURROGATE.test(value),
    "Room name must not contain control, bidi or lone-surrogate characters",
  );

/** Same-SQL room storage adapter. create() must create a fresh private room;
 * stored() returns its undecorated row. enrollPrivate() may retain private setup
 * intent and fresh local members, but cannot start work or spend. */
export interface RoomForkStoragePort {
  readonly principal: Principal;
  atomic<T>(operation: () => T): T;
  assertDiscoveryScope(workspace: RoomLifecycleWorkspacePort): void;
  create(input: RoomCreateRequest): RoomWorkspace;
  stored(id: string): RoomWorkspace;
  checked(id: string, expectedRevision: number): RoomWorkspace;
  put(room: RoomWorkspace): void;
  event(id: string, event: string, data: Record<string, unknown>): void;
  enrollPrivate(id: string, workspace: RoomLifecycleWorkspacePort): RoomWorkspace;
  changed(room: RoomWorkspace, event: string, data: Record<string, unknown>): RoomWorkspace;
}

/** Native RoomStore.forkCatalogue, exposed through its storage boundary.
 * Only the approved inert catalogue and definition bytes are copied. */
export function forkCatalogueRoom(
  host: RoomForkStoragePort,
  source: BackroomManifest,
  name: string | undefined,
  workspace: RoomLifecycleWorkspacePort,
): RoomWorkspace {
  return host.atomic(() => {
    host.assertDiscoveryScope(workspace);
    const dependencies = forkDependencies(source);
    const skills = inheritedSkills(source);
    const service = dependencies.services[0];
    const definition = dependencies.definition;
    const created = host.create({
      name: roomCreateNameSchema.parse(name ?? source.room_id),
      description: service.title,
      brief: service.required_inputs_schema.properties.brief.description,
      visibility: "private",
      kind: source.archetype,
      config: source.video_tool
        ? { kind: "video", tool: source.video_tool, shots: [], storyboard: "" }
        : definition && "config" in definition ? definition.config : undefined,
    });
    // Never install decorated capabilities, retained live work or a source's
    // agent membership. The native store guarantees these fresh-row invariants;
    // an external host adapter must prove the same before any fork is retained.
    const room = host.stored(created.room_id);
    // The stored row must be the fresh room just created, in this
    // principal's project and not already owned by someone else (or
    // carrying a retained token binding): owner_id is assigned below, so
    // without this a retained empty private room returned by the host
    // adapter would silently change hands instead of being refused.
    assert(room.room_id === created.room_id &&
      room.project_id === host.principal.project_id &&
      (room.owner_id === undefined || room.owner_id === host.principal.owner_id) &&
      room.token_binding === undefined &&
      room.visibility === "private" && !room.roles.length &&
      !room.context.length && !room.linked_tasks.length && !room.artifacts.length &&
      !room.capabilities.length && room.session === null,
    "FORK_LIVE_AUTHORITY_FORBIDDEN", 409);
    room.owner_id = host.principal.owner_id;
    room.campus_id = source.campus_id;
    room.cloned_from_room_id = source.room_id;
    room.cloned_from_manifest_sha256 = source.manifest_sha256;
    room.skill_dependencies = dependencies;
    Object.assign(room, skills);
    host.put(room);
    host.event(room.room_id, "room.public_forked", {
      source_launch_identity: { schema_version: 1, name: source.room_id },
      source_room_id: source.room_id,
      manifest_sha256: source.manifest_sha256,
      skills_manifest_sha256: skills.skills_manifest_sha256,
      inherited_authority: false,
    });
    return host.enrollPrivate(room.room_id, workspace);
  });
}

/** Native RoomStore.saveSkills, inside the owner's session and lease transaction. */
export function saveRoomSkills(
  host: RoomForkStoragePort,
  roomId: string,
  expectedRevision: number,
  skills: RoomSkills,
): RoomWorkspace {
  const room = host.checked(roomId, expectedRevision);
  assert(room.visibility === "private" &&
    (room.owner_id === undefined || room.owner_id === host.principal.owner_id), "ROOM_NOT_OWNER", 403);
  room.owner_id = host.principal.owner_id;
  // The retained room must not alias the caller's manifest: mutating the
  // input after save would otherwise rewrite the saved skills (and break
  // their verified hash) without a revision or event.
  Object.assign(room, structuredClone(skills));
  return host.changed(room, "room.skills_updated", { skills_manifest_sha256: skills.skills_manifest_sha256 });
}
