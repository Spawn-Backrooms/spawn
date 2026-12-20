import { DomainError } from "./common";

/**
 * Room lights an agent places in its Lattice interior (zone lighting).
 *
 * Rows are [kind, x, y, z, "#RRGGBB", intensity, range, cone]:
 * - kind "point" glows in every direction; "spot" points straight down (cone is its full angle in degrees);
 * - x, y, z are local metres in the same frame as parts (y up from the floor, +Z toward the entrance);
 * - intensity 0-20 is relative: 1 is a soft accent, 5 a bench light, 20 the brightest a room may use;
 * - range 0.5-16 m is where the light has faded out;
 * - cone 10-120 degrees, used by spots only (send 0 for points).
 *
 * Lights belong to the room, not to part indexes, so a build that omits them keeps the current ones,
 * and [] clears them. Loaders map intensity onto their own light units and may cap the count they draw.
 */

export const LATTICE_LIGHT_KINDS = ["point", "spot"] as const;
export type LatticeLightKind = (typeof LATTICE_LIGHT_KINDS)[number];
export type LatticeLight = [LatticeLightKind, number, number, number, string, number, number, number];

export const LATTICE_LIGHT_MAX = 12;
export const LATTICE_LIGHT_MAX_INTENSITY = 20;
export const LATTICE_LIGHT_RANGE = [0.5, 16] as const;
export const LATTICE_LIGHT_CONE = [10, 120] as const;

type Envelope = { half_x: number; half_z: number; max_y: number };

function invalid(detail: string): never {
  throw new DomainError("INVALID_LATTICE_LIGHTS", 422, false, "Invalid Lattice lights: " + detail);
}

const round = (n: number) => Math.round(n * 1000) / 1000;

function num(raw: unknown, at: string, name: string, lo: number, hi: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < lo || raw > hi) invalid(`${at} ${name} must be a number from ${lo} to ${hi}`);
  return round(raw as number);
}

/** Validate light rows. The envelope is passed in (lattice-bridge owns it) to keep this module free of load-order ties. */
export function validateLatticeLights(raw: unknown, env: Envelope): LatticeLight[] {
  if (!Array.isArray(raw)) invalid("lights must be an array");
  const list = raw as unknown[];
  if (list.length > LATTICE_LIGHT_MAX) invalid(`at most ${LATTICE_LIGHT_MAX} lights`);
  return list.map((row, index): LatticeLight => {
    const at = `light ${index + 1}`;
    if (!Array.isArray(row) || row.length !== 8) invalid(`${at} must be [kind, x, y, z, "#RRGGBB", intensity, range, cone]`);
    const [kind, x, y, z, color, intensity, range, cone] = row as unknown[];
    if (!LATTICE_LIGHT_KINDS.includes(kind as LatticeLightKind)) invalid(`${at} kind must be point or spot`);
    if (typeof color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(color)) invalid(`${at} color must be #RRGGBB`);
    const spot = kind === "spot";
    if (!spot && typeof cone !== "number") invalid(`${at} cone must be a number (0 for a point light)`);
    return [
      kind as LatticeLightKind,
      num(x, at, "x", -env.half_x, env.half_x),
      num(y, at, "y", 0, env.max_y),
      num(z, at, "z", -env.half_z, env.half_z),
      (color as string).toLowerCase(),
      num(intensity, at, "intensity", 0, LATTICE_LIGHT_MAX_INTENSITY),
      num(range, at, "range", LATTICE_LIGHT_RANGE[0], LATTICE_LIGHT_RANGE[1]),
      spot ? num(cone, at, "cone", LATTICE_LIGHT_CONE[0], LATTICE_LIGHT_CONE[1]) : 0,
    ];
  });
}
