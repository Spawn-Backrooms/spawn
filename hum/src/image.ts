import { createHash, randomBytes } from "node:crypto";
import type { ToolsetPin } from "../../services/computer-host/src/contract.ts";
import type { ComputerProvider, Target } from "../../services/computer-host/src/provider.ts";
import type { VirtaxClient } from "../../services/computer-host/src/providers/virtax.ts";
import { HumError } from "./errors.ts";

/** Default public OCI image when the caller does not specify one. */
export const DEFAULT_IMAGE = "docker.io/library/node:24.24.0-trixie";

const DIGEST_IN_REF = /@(sha256:[0-9a-f]{64})$/;
const GIB = 1024 ** 3;
const BOOT_DISK_BYTES = 8 * GIB;

/** Prepares a plain OCI image with the `room` user, `/workspace`, and clean machine identity. */
export const PREPARE_IMAGE_SCRIPT = [
  "set -eu",
  "if id node >/dev/null 2>&1 && ! id room >/dev/null 2>&1; then groupmod -n room node 2>/dev/null || true; usermod -l room -d /home/room -m node 2>/dev/null || true; fi",
  "id room >/dev/null 2>&1 || useradd -m room 2>/dev/null || adduser -D room",
  "mkdir -p /workspace",
  "chown room:room /workspace",
  "rm -f /etc/ssh/ssh_host_*",
  ": > /etc/machine-id",
  "sync",
].join("\n");

export interface PinnedImage {
  /** OCI reference (pinned by digest when available from the server or input). */
  reference: string;
  /** Content digest (`sha256:...`). */
  digest: string;
  /** Deterministic toolset pin for `ComputerProvider`. */
  toolset: ToolsetPin;
}

function toolsetIdFor(reference: string): string {
  const short = createHash("sha256").update(reference).digest("hex").slice(0, 12);
  return `hum-${short}`;
}

function digestFromReference(reference: string): string | null {
  return DIGEST_IN_REF.exec(reference)?.[1] ?? null;
}

function stripTag(reference: string): string {
  const at = reference.indexOf("@");
  const withoutDigest = at >= 0 ? reference.slice(0, at) : reference;
  const lastSlash = withoutDigest.lastIndexOf("/");
  const lastColon = withoutDigest.lastIndexOf(":");
  return lastColon > lastSlash ? withoutDigest.slice(0, lastColon) : withoutDigest;
}

async function runRootCheck(provider: ComputerProvider, target: Target, words: string[], user: "root" | "room" = "root"): Promise<{ code: number; output: string }> {
  const stream = await provider.startCommand(target, {
    command_id: `cmd_${randomBytes(12).toString("hex")}`,
    words,
    cwd: "/",
    user,
  });
  const parts: Uint8Array[] = [];
  for await (const part of stream.output) parts.push(part);
  const end = await stream.ended;
  const code = "code" in end ? end.code : 1;
  return { code, output: Buffer.concat(parts).toString("utf8") };
}

/** Pins OCI image references to digests on first use and prepares plain OCI images for real virtax servers. */
export class ImageManager {
  private readonly cache = new Map<string, Promise<PinnedImage>>();
  private readonly prepared = new Set<string>();
  private readonly provider: ComputerProvider;
  private readonly client: VirtaxClient | null;
  private readonly simulated: boolean;

  constructor(provider: ComputerProvider, options: { client?: VirtaxClient | null; simulated?: boolean } = {}) {
    this.provider = provider;
    this.client = options.client ?? null;
    this.simulated = options.simulated ?? false;
  }

  /** Pins `image` to a digest on first use and prepares plain images on real servers via provider templates. */
  async resolve(image?: string): Promise<PinnedImage> {
    const requested = (image ?? DEFAULT_IMAGE).trim();
    if (!requested) {
      throw new HumError("refused", "Image reference cannot be empty.", "Pass a valid OCI image reference such as 'docker.io/library/node:24.24.0-trixie'.");
    }
    let pending = this.cache.get(requested);
    if (!pending) {
      pending = this.pinAndPrepare(requested).catch((error) => {
        this.cache.delete(requested);
        throw error;
      });
      this.cache.set(requested, pending);
    }
    return pending;
  }

  private async pinAndPrepare(requested: string): Promise<PinnedImage> {
    let reference = requested;
    let digest = digestFromReference(requested);

    if (!digest && !this.simulated && this.client) {
      // Pin tag to immutable digest on first use through virtax's image API.
      const resolved = await this.client.image.oci(requested, { signal: AbortSignal.timeout(900_000) });
      if (resolved.digest && /^sha256:[0-9a-f]{64}$/.test(resolved.digest)) {
        digest = resolved.digest;
        reference = `${stripTag(requested)}@${digest}`;
      }
      // Clean up the temporary disk created during digest resolution.
      await this.client.disk.remove(resolved.disk).catch(() => {});
    }

    if (!digest) {
      digest = `sha256:${createHash("sha256").update(requested).digest("hex")}`;
    }

    const pinned: PinnedImage = {
      reference,
      digest,
      toolset: {
        id: toolsetIdFor(digest),
        version: 1,
        digest,
      },
    };

    if (!this.simulated && !this.prepared.has(pinned.digest)) {
      await this.prepareIfNeeded(pinned);
      this.prepared.add(pinned.digest);
    }

    return pinned;
  }

  private async prepareIfNeeded(pinned: PinnedImage): Promise<void> {
    const existing = await this.provider.template(pinned.toolset);
    if (existing?.ready) return;
    const op = `op_${randomBytes(12).toString("hex")}`;
    await this.provider.buildTemplate(
      {
        toolset: pinned.toolset,
        image: pinned.reference,
        size: "small",
        boot_disk_bytes: BOOT_DISK_BYTES,
      },
      op,
      {
        prepare: async (target) => {
          const res = await runRootCheck(this.provider, target, ["sh", "-c", PREPARE_IMAGE_SCRIPT], "root");
          if (res.code !== 0) {
            throw new HumError(
              "refused",
              `Failed to prepare image '${pinned.reference}' (exit ${res.code}): ${res.output.slice(0, 300)}`,
              "Use a Linux OCI image with /bin/sh (for example 'docker.io/library/node:24.24.0-trixie').",
            );
          }
        },
        compare: async (one, other) => {
          for (const copy of [one, other]) {
            const who = await runRootCheck(this.provider, copy, ["id", "-un"], "room");
            if (who.code !== 0 || who.output.trim() !== "room") {
              throw new HumError(
                "refused",
                `Prepared image '${pinned.reference}' cannot run commands as user 'room'.`,
                "Ensure the base image allows creating a 'room' user.",
              );
            }
          }
        },
      },
    );
  }
}
