import { randomBytes, verify, type KeyObject } from "node:crypto";
import type { Socket } from "node:net";
import { canonical, computerId, digest } from "./contract.ts";
import type { Caller } from "./book.ts";

export type ManagedIdentity = {
  computer_id: string; generation: number; machine: string; boot: string;
  lease_generation: number;
  /** Digest of the approved tenant, installation, authority epochs and policy. */
  scope: string;
};
export type ManagedProof = ManagedIdentity & {
  nonce: string; issued_ms: number; expires_ms: number;
};
export type ManagedGrant = {
  identity: ManagedIdentity;
  routes: readonly { key: string; site: string; path: string; method: "GET" | "POST" }[];
  /** The issuer must abort on revoke, replacement, grant expiry or transport loss. */
  ended: AbortSignal;
};

/** Trusted local control plane only. The attestor must bind the challenge to
 * this authenticated transport peer. Never infer it from the source IP or an
 * HTTP header. The verification key belongs to the host outside the guest. */
export interface ManagedSource {
  hostKey: KeyObject;
  attest(socket: Socket, nonce: string): Promise<{ proof: ManagedProof; signature: Uint8Array } | null>;
  current(computer: string): ManagedGrant | null;
}

export const proofBytes = (proof: ManagedProof) =>
  Buffer.from(canonical(["spawn.gateway.boxd.v1", proof]));

const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const opaque = (id: string) => typeof id === "string" && /^[a-zA-Z0-9_.:\-]{1,128}$/.test(id);

/** A fresh challenge per request, including on a reused connection. No replay
 * cache, permission or secret is stored on the socket. */
export async function managedCaller(source: ManagedSource, socket: Socket): Promise<Caller | null> {
  try {
    if (source.hostKey.type !== "public" || source.hostKey.asymmetricKeyType !== "ed25519") return null;
    const nonce = randomBytes(32).toString("base64url");
    const answer = await source.attest(socket, nonce);
    if (!answer || socket.destroyed) return null;
    const p = structuredClone(answer.proof);
    if (p.nonce !== nonce || !positive(p.issued_ms) || !positive(p.expires_ms) ||
        p.issued_ms > Date.now() || p.expires_ms <= Date.now() || p.expires_ms - p.issued_ms > 30_000 ||
        !positive(p.generation) || !positive(p.lease_generation) || !opaque(p.machine) || !opaque(p.boot) ||
        !verify(null, proofBytes(p), source.hostKey, answer.signature)) return null;
    const identity: ManagedIdentity = {
      machine: p.machine, computer_id: computerId(p.computer_id, "computer_id"), generation: p.generation,
      lease_generation: p.lease_generation, boot: p.boot, scope: digest(p.scope, "scope"),
    };
    const grant = source.current(identity.computer_id);
    if (!grant) return null;
    const end = performance.now() + (p.expires_ms - Date.now());
    const current = () => {
      try {
        const active = source.current(identity.computer_id);
        if (active && active.ended === grant.ended && !active.ended.aborted &&
            performance.now() < end && Date.now() < p.expires_ms &&
            canonical(active.identity) === canonical(identity)) return active;
      } catch { /* An unavailable authority closes the gate. */ }
      return null;
    };
    const valid = () => current() !== null;
    if (!valid()) return null;
    return {
      machine: identity.machine, computer_id: identity.computer_id, generation: identity.generation,
      managed: {
        lease: identity.lease_generation, end, ended: grant.ended, valid,
        allows: (name, site, path, method) => /^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(path) &&
          (method === "GET" || method === "POST") &&
          current()?.routes.some(r => r.key === name && r.site === site &&
            r.path === path && r.method === method) === true,
      },
    };
  } catch { return null; }
}
