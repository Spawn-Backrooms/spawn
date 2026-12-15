import { z } from "zod";
import type { Principal } from "../contracts";
import {
  WorkspaceSessionFence,
  type CoreSessionBinding,
} from "../session-fence";
import {
  readOwnedPrivateRoom,
  requireRoomCapacity,
} from "./room-lifecycle-observation";
import { verifiedSkillsHash } from "./room-skills";
import { assert, hash, noSecrets, rows, type SqlLike } from "../common";

export const privateRunReceiptPath =
  /^\/api\/v1\/rooms\/([A-Za-z0-9_-]{1,160})\/agents\/(local_agent_[a-f0-9]{32})\/runs\/receipt$/;

export const privateRunReceiptQuery = z.strictObject({
  room_id: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,160}$(?![\s\S])/)
    .refine((value) => noSecrets(value) && !/sk-or-v1-/i.test(value)),
  binding_id: z.string().regex(/^local_agent_[a-f0-9]{32}$(?![\s\S])/),
  key: z
    .string()
    .regex(/^[\x21-\x7e]{1,160}$(?![\s\S])/)
    .refine((value) => noSecrets(value) && !/sk-or-v1-/i.test(value)),
  intent_sha256: z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),
});

export type PrivateRunReceiptQuery = z.infer<typeof privateRunReceiptQuery>;

// Retained rows are authority evidence, not trusted JSON: a body that does
// not parse to a plain object proves nothing and must read exactly like an
// absent receipt, never as a raw parser/SQLite error the caller maps to a
// distinguishable unavailable response.
function retainedObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string") return null;
  try {
    const value: unknown = JSON.parse(raw);
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function privateRunReceiptInput(
  request: Request,
): PrivateRunReceiptQuery {
  const url = new URL(request.url);
  const path = privateRunReceiptPath.exec(url.pathname);
  assert(path, "NOT_FOUND", 404);
  assert(request.method === "GET", "METHOD_NOT_ALLOWED", 405);
  assert(
    !url.search && request.body === null && !request.headers.has("upgrade"),
    "INVALID_ROOM_AGENT_REQUEST",
    422,
  );
  const parsed = privateRunReceiptQuery.safeParse({
    room_id: path[1],
    binding_id: path[2],
    key: request.headers.get("idempotency-key"),
    intent_sha256: request.headers.get("x-spawn-intent-sha256"),
  });
  assert(parsed.success, "INVALID_ROOM_AGENT_REQUEST", 422);
  return parsed.data;
}

// Called inside an authorized Workspace read. Never reconstruct the brief,
// run command(), or read the model output to recover the receipt pointer.
export function readPrivateRunPointer(
  sql: SqlLike,
  query: PrivateRunReceiptQuery,
  lease: number,
): { run_id: string } {
  const { room_id, binding_id, key, intent_sha256 } = query;
  const tables = rows(
    sql,
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name IN ('commands','local_agent_runs_v1')",
  );
  assert(tables.length === 2, "ROOM_AGENT_RUN_NOT_FOUND", 404);
  // Parse the retained result/run bodies in JS, not SQLite json_extract:
  // json_extract throws a raw malformed-JSON error on a corrupt body and
  // reads duplicate members first-wins, while every other reader of these
  // rows uses JSON.parse last-wins, so a body naming the run first and a
  // different run last could pass here and fail everywhere else.
  const [command] = rows<{ body_hash: string; result: string }>(
    sql,
    "SELECT body_hash,result FROM commands WHERE route=? AND key=?",
    "room-agent-v1/run/" + room_id,
    key,
  );
  const result = command && retainedObject(command.result);
  const runId =
    result && typeof result.run_id === "string" ? result.run_id : null;
  const [row] = runId
    ? rows<{ id: string; room: string; binding: string; body: string }>(
        sql,
        "SELECT id,room,binding,body FROM local_agent_runs_v1 WHERE id=? AND room=? AND binding=?",
        runId,
        room_id,
        binding_id,
      )
    : [];
  const run = row && retainedObject(row.body);
  assert(
    command &&
      row &&
      run &&
      run.run_id === row.id &&
      run.room_id === row.room &&
      run.binding_id === row.binding &&
      run.lease_generation === lease &&
      /^local_run_[a-f0-9]{32}$(?![\s\S])/.test(row.id) &&
      /^sha256:[a-f0-9]{64}$(?![\s\S])/.test(command.body_hash) &&
      hash([key, command.body_hash]).slice(7) === intent_sha256,
    "ROOM_AGENT_RUN_NOT_FOUND",
    404,
  );
  return { run_id: row.id };
}

// A pointer is not a new admission or output release. Do not load keys,
// reserve a grant, consult a provider or advance a run during this lookup.
// The caller binds the DO identity and holds one synchronous transaction.
export function observePrivateRunReceipt(
  sql: SqlLike,
  session: { principal: Principal; binding: CoreSessionBinding },
  query: PrivateRunReceiptQuery,
  now: number,
) {
  const { principal, binding } = session;
  const { owner_id, project_id } = principal;
  WorkspaceSessionFence.assertExistingWorkspaceSession(
    sql,
    binding,
    { owner_id, project_id },
    now,
  );
  const unavailable = "ROOM_AGENT_RUN_NOT_FOUND";
  const tables = rows(
    sql,
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name IN ('workspace_identity','room_workspaces','local_agent_bindings_v1')",
  );
  assert(tables.length === 3, unavailable, 404);
  const [retained] = rows<{ body: string }>(
    sql,
    "SELECT body FROM workspace_identity WHERE id=1",
  );
  const retainedIdentity = retained && retainedObject(retained.body);
  assert(
    retainedIdentity && hash(retainedIdentity) === hash(principal),
    unavailable,
    404,
  );
  const room = readOwnedPrivateRoom(sql, binding, query.room_id);
  const generation = requireRoomCapacity(sql, query.room_id);
  const manifest = verifiedSkillsHash(room);
  assert(
    manifest && Number.isSafeInteger(generation) && generation > 0,
    unavailable,
    404,
  );
  const [row] = rows<{ body: string }>(
    sql,
    "SELECT body FROM local_agent_bindings_v1 WHERE room=? AND id=? AND revision=? AND active=1",
    query.room_id,
    query.binding_id,
    room.revision,
  );
  assert(row, unavailable, 404);
  const pin = retainedObject(row.body);
  assert(
    pin &&
      (pin.kind === "byok" || pin.kind === "byoa") &&
      pin.room_id === query.room_id &&
      pin.binding_id === query.binding_id &&
      pin.revision === room.revision &&
      pin.lease_generation === generation &&
      pin.skills_manifest_sha256 === manifest &&
      room.skills?.some((skill) => skill.skill_id === pin.skill_id),
    unavailable,
    404,
  );
  return readPrivateRunPointer(sql, query, generation);
}
