import { registerHooks } from 'node:module';

// SPAWN's TypeScript sources use extensionless relative imports. Resolve only
// those imports, only while loading the public commissioning contract in Node.
const source = new URL('../../protocol/spawn-backend/src/', import.meta.url);
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.startsWith(source.href) && /^\.\.?\/[\w/-]+$/.test(specifier)) {
      return nextResolve(specifier + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
let common, commissioning;
try {
  common = await import(new URL('common.ts', source));
  commissioning = await import(new URL('commissioning/protocol.ts', source));
} finally {
  hook.deregister();
}
export const { hash } = common;
const { validateCommissionTerms } = commissioning;

const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function isSolanaAddress(value) {
  if (typeof value !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false;
  let decoded = 0n;
  for (const digit of value) decoded = decoded * 58n + BigInt(alphabet.indexOf(digit));
  // The all-zero key is the System Program, not a wallet (as prepareBullHire refuses it).
  if (decoded === 0n) return false;
  const leadingZeros = value.match(/^1*/)[0].length;
  const bytes = decoded === 0n ? 0 : Math.ceil(decoded.toString(16).length / 2);
  return leadingZeros + bytes === 32;
}

// Keccak-256 (the original Keccak padding, not FIPS SHA3-256), enough to
// verify an EIP-55 checksum. Node's crypto offers sha3-256 only, whose
// different domain byte would checksum every address wrongly.
const KECCAK_RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
// Rotation offsets r[x][y], indexed x + 5y like the state lanes.
const KECCAK_ROT = [
  0, 36, 3, 41, 18, 1, 44, 10, 45, 2, 62, 6, 43, 15, 61,
  28, 55, 25, 21, 56, 27, 20, 39, 8, 14,
];
const MASK64 = (1n << 64n) - 1n;
const rotl64 = (value, shift) =>
  shift === 0 ? value : ((value << BigInt(shift)) | (value >> BigInt(64 - shift))) & MASK64;

function keccak256Hex(ascii) {
  const rate = 136;
  const bytes = [...ascii].map(char => char.charCodeAt(0));
  bytes.push(0x01);
  while (bytes.length % rate !== rate - 1) bytes.push(0);
  bytes.push(0x80);
  const state = new Array(25).fill(0n);
  for (let block = 0; block < bytes.length; block += rate) {
    for (let i = 0; i < rate; i++) {
      state[i >> 3] ^= BigInt(bytes[block + i]) << BigInt(8 * (i & 7));
    }
    for (const rc of KECCAK_RC) {
      const column = Array.from({ length: 5 }, (_, x) =>
        state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20]);
      for (let x = 0; x < 5; x++) {
        const delta = column[(x + 4) % 5] ^ rotl64(column[(x + 1) % 5], 1);
        for (let y = 0; y < 5; y++) state[x + 5 * y] ^= delta;
      }
      const moved = new Array(25);
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          moved[y + 5 * ((2 * x + 3 * y) % 5)] = rotl64(state[x + 5 * y], KECCAK_ROT[x + 5 * y]);
        }
      }
      for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) {
          state[x + 5 * y] = moved[x + 5 * y] ^
            (~moved[((x + 1) % 5) + 5 * y] & moved[((x + 2) % 5) + 5 * y]);
        }
      }
      state[0] ^= rc;
    }
  }
  let hex = '';
  for (let i = 0; i < 32; i++) {
    hex += Number((state[i >> 3] >> BigInt(8 * (i & 7))) & 0xffn).toString(16).padStart(2, '0');
  }
  return hex;
}

// A mixed-case EVM address is an EIP-55 checksummed address: the case of
// each hex letter encodes a checksum nibble, which is what catches a
// mistyped payout wallet. Lowercasing it without checking, as before,
// silently accepted a corrupted checksum as a different wallet. Uniform
// lower/upper spellings carry no checksum and stay accepted.
function isValidEvmRef(ref) {
  const hex = ref.slice(2);
  const lower = hex.toLowerCase();
  if (hex === lower || hex === hex.toUpperCase()) return true;
  const digest = keccak256Hex(lower);
  return [...hex].every((char, i) =>
    !/[a-f]/i.test(char) ||
    (char === char.toUpperCase()) === (parseInt(digest[i], 16) >= 8));
}

function checkCommercialTerms(commercial, now, deadline) {
  const fields = ['payer', 'payee', 'arbiter', 'amount', 'expiryHours'];
  if (!commercial || typeof commercial !== 'object' ||
      Object.keys(commercial).some(field => field !== 'ref' && !fields.includes(field)) ||
      !fields.every(field => Object.hasOwn(commercial, field))) {
    throw new Error('Expected payer, payee, arbiter, amount, expiryHours and optional ref');
  }
  const { payer, payee, arbiter, amount, expiryHours } = commercial;
  const hasRef = Object.hasOwn(commercial, 'ref');
  const ref = hasRef ? commercial.ref : undefined;
  if (hasRef && (typeof ref !== 'string' || !/^0x[\da-fA-F]{40}$/.test(ref) || /^0x0{40}$/.test(ref) || !isValidEvmRef(ref))) {
    throw new Error('This example accepts the partner payout wallet address form of ref');
  }
  const parties = [payer, payee, arbiter];
  if (!parties.every(isSolanaAddress) || new Set(parties).size !== parties.length) {
    throw new Error('Expected three distinct Solana public keys for payer, payee and arbiter');
  }
  // USDC has six decimals and its SPL amount is an unsigned 64-bit integer.
  if (typeof amount !== 'string' || !/^(0|[1-9][0-9]{0,13})(\.[0-9]{1,6})?$/.test(amount)) {
    throw new Error('Expected a decimal USDC amount in whole units');
  }
  const [whole, fraction = ''] = amount.split('.');
  const atomic = BigInt(whole + fraction.padEnd(6, '0'));
  if (atomic === 0n || atomic > 2n ** 64n - 1n) throw new Error('USDC amount outside SPL range');
  if (!Number.isInteger(expiryHours) || expiryHours < 1 || expiryHours > 8760) {
    throw new Error('Bull agreement expiry must be 1 to 8760 whole hours');
  }
  if (BigInt(now) + BigInt(expiryHours) * 3_600_000n <= BigInt(deadline)) {
    throw new Error('Escrow expiry must leave time to review after the SPAWN delivery deadline');
  }
  // The agreement is hashed into the SPAWN commitment below, so one escrow
  // must have one spelling: '25.500000' and '25.5' are the same atomic
  // amount, and an EVM ref differs only by checksum case. Canonicalize both
  // before they reach the request body or the commitment hash.
  const fractionDigits = String(atomic % 1_000_000n).padStart(6, '0').replace(/0+$/, '');
  const canonicalAmount = String(atomic / 1_000_000n) + (fractionDigits ? '.' + fractionDigits : '');
  return {
    chain: 'solana',
    template: 'arbiter_escrow',
    asset: 'usdc',
    amount: canonicalAmount, payer, payee, arbiter, expiryHours,
    ...(hasRef ? { ref: ref.toLowerCase() } : {}),
  };
}

export function planCommission({ order, card, commercial, now }) {
  const work = validateCommissionTerms(order, card, now);
  if (!work.independent_review_required || work.partial_delivery_allowed) {
    throw new Error('This example requires complete delivery and independent SPAWN review');
  }
  const agreement = checkCommercialTerms(commercial, now, work.deadline_at);
  const orderHash = hash(work);
  const commitment = hash({ example: 'spawn-bull-commission-v1', orderHash, agreement });
  const terms = 'SPAWN commission ' + commitment;
  return {
    state: 'local_preview',
    orderHash,
    expectedSolanaTermsHash: hash(terms).replace('sha256:', '0x'),
    request: {
      method: 'POST',
      url: 'https://www.bull.family/api/v1/templates',
      body: { ...agreement, terms },
    },
  };
}
