import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { z } from "zod";
import { assert, DomainError } from "../common";

/**
 * Empirical Base bull-agreement v2 prepare commitment, reproduced on
 * 2026-12-04 using 11 unsigned HTTP 200 responses (8 differential + 3 held-out)
 * and an independent offline Keccak implementation. The upstream server
 * source/authoritative encoder was not available. See retained fixture.
 * A mismatch fails closed; never infer payment or authority from this hash.
 */
export const BULL_X402_OBSERVED_COMMITMENT_PROFILE =
  "bull-x402-prepare-observed-2026-12-04" as const;
// A mixed-case payTo is an EIP-55 checksummed address: the casing is the
// typo check. Lowercasing it into the commitment without verifying the
// checksum accepted a corrupted checksummed address (one letter's case
// flipped) as the same payee, defeating the only error detection the
// spelling carries. All-lower and all-upper spellings carry no checksum
// and stay accepted, as the retained held-out vectors use them.
function payToChecksumValid(payTo:string):boolean {
  const hex=payTo.slice(2),lower=hex.toLowerCase();
  if (hex===lower||hex===hex.toUpperCase()) return true;
  const digest=bytesToHex(keccak_256(new TextEncoder().encode(lower)));
  return [...hex].every((char,index)=>
    char===(/[a-f]/.test(lower[index])&&parseInt(digest[index],16)>=8
      ? lower[index].toUpperCase() : lower[index]));
}
const fields=z.object({
  payTo:z.string().regex(/^0x[0-9a-fA-F]{40}$/)
    .refine(a=>a.toLowerCase()!=="0x"+"0".repeat(40))
    .refine(payToChecksumValid),
  nonce:z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  // Narrow SPAWN offer profile: a canonical opaque resource digest, not an
  // arbitrary path or URL. Both variable strings exclude the delimiter.
  resource:z.string().regex(/^sha256:[a-f0-9]{64}$/),
}).strict();

/** Match only the observed profile; the amount, payer, asset, arbiter,
 * chain, expiry and dispute bounds must be checked by the lock observer. */
export function bullX402ObservedCommitment(input:unknown):string {
  let parsed: ReturnType<typeof fields.safeParse>;
  try {
    parsed=fields.safeParse(input);
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError("BULL_X402_COMMITMENT_INPUT_INVALID",422);
  }
  assert(parsed.success,"BULL_X402_COMMITMENT_INPUT_INVALID",422);
  const {payTo,nonce,resource}=parsed.data;
  return "0x"+bytesToHex(keccak_256(
    new TextEncoder().encode("x402|"+payTo.toLowerCase()+"|"+nonce+"|"+resource),
  ));
}
