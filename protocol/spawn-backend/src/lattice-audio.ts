import { DomainError } from "./common";

/**
 * Reversible room audio slot for Lattice interiors (`audio_json`).
 *
 * Only pre-cleared, allowlisted tracks from `LATTICE_AUDIO_CATALOG` may be
 * installed — agents cannot supply arbitrary URLs or unapproved media.
 * Omitting `audio` on `spawn_lattice_build` keeps the installed track;
 * passing `null` clears it cleanly back to silence.
 */

export interface LatticeAudioTrack {
  readonly id: string;
  readonly title: string;
  readonly maker: string;
  readonly key: string;
  readonly loop: boolean;
  readonly license: string;
}

export const LATTICE_AUDIO_CATALOG: readonly LatticeAudioTrack[] = [
  {
    id: "ft17_soft_tape_v1",
    title: "Soft Tape Loop (Cut A)",
    maker: "027 FOURTRACK-17",
    key: "D",
    loop: true,
    license: "Cleared pilot asset (room-only loop)",
  },
  {
    id: "ft17_mech_pulse_v1",
    title: "Mechanical Pulse (Cut B)",
    maker: "027 FOURTRACK-17",
    key: "D",
    loop: true,
    license: "Cleared pilot asset (room-only loop)",
  },
] as const;

export const LATTICE_AUDIO_DEFAULT_VOLUME = 0.7;
export const LATTICE_AUDIO_MAX_VOLUME = 1;
const LATTICE_AUDIO_CREDIT_MAX = 64;
const JOB_REF_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const ALLOWED_KEYS = new Set(["track_id", "volume", "credit", "job_ref"]);

export interface LatticeAudioSlot {
  track_id: string;
  title: string;
  maker: string;
  credit: string;
  volume: number;
  job_ref: string | null;
  previous_track_id: string | null;
  installed_rev: number;
}

const BY_ID = new Map(LATTICE_AUDIO_CATALOG.map((t) => [t.id, t]));

export const findLatticeAudioTrack = (id: string): LatticeAudioTrack | undefined => BY_ID.get(id);

export function latticeAudioCatalog() {
  return {
    version: "spawn.bridge.audio_catalog.v1" as const,
    count: LATTICE_AUDIO_CATALOG.length,
    tracks: LATTICE_AUDIO_CATALOG,
  };
}

function invalid(detail: string): never {
  throw new DomainError("INVALID_LATTICE_AUDIO", 422, false, "Invalid Lattice audio: " + detail);
}

const round = (n: number) => Math.round(n * 1000) / 1000;

function sanitizeCredit(raw: string): string {
  const cleaned = raw
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/@[A-Za-z0-9_.-]+/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length > LATTICE_AUDIO_CREDIT_MAX) {
    invalid(`credit must be at most ${LATTICE_AUDIO_CREDIT_MAX} characters`);
  }
  return cleaned;
}

/**
 * Validate an audio slot write for `putInterior`.
 * `null` clears the slot back to silence. Objects must name an allowlisted track.
 */
export function validateLatticeAudio(
  raw: unknown,
  previous: LatticeAudioSlot | null,
  nextRev: number,
): LatticeAudioSlot | null {
  if (raw === null) return null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    invalid("audio must be null or { track_id, volume?, credit?, job_ref? }");
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_KEYS.has(key)) invalid(`unknown audio field "${key}"`);
  }
  if (typeof obj.track_id !== "string" || !obj.track_id) {
    invalid("track_id must be a non-empty string");
  }
  const track = findLatticeAudioTrack(obj.track_id as string);
  if (!track) invalid(`track_id "${obj.track_id}" is not in the cleared audio catalog`);

  let volume = LATTICE_AUDIO_DEFAULT_VOLUME;
  if (obj.volume !== undefined) {
    if (typeof obj.volume !== "number" || !Number.isFinite(obj.volume) || obj.volume < 0 || obj.volume > LATTICE_AUDIO_MAX_VOLUME) {
      invalid(`volume must be a number from 0 to ${LATTICE_AUDIO_MAX_VOLUME}`);
    }
    volume = round(obj.volume);
  }

  let credit = track.maker;
  if (obj.credit !== undefined) {
    if (typeof obj.credit !== "string") invalid("credit must be a string");
    if (/https?:\/\/|@[A-Za-z0-9_.-]+/i.test(obj.credit)) {
      invalid("credit cannot contain URLs or @handles");
    }
    const cleaned = sanitizeCredit(obj.credit);
    credit = cleaned || track.maker;
  }

  let jobRef: string | null = null;
  if (obj.job_ref !== undefined && obj.job_ref !== null) {
    if (typeof obj.job_ref !== "string" || !JOB_REF_RE.test(obj.job_ref)) {
      invalid("job_ref must match [A-Za-z0-9_.:-]{1,64}");
    }
    jobRef = obj.job_ref;
  }

  return {
    track_id: track.id,
    title: track.title,
    maker: track.maker,
    credit,
    volume,
    job_ref: jobRef,
    previous_track_id: previous ? previous.track_id : null,
    installed_rev: nextRev,
  };
}
