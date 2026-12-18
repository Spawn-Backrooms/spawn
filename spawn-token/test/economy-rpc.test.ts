import { describe, expect, it } from 'vitest';
import { Keypair, PublicKey, type Connection } from '@solana/web3.js';
import { createEconomyRpcAdapter } from '../src/economy/rpc.js';
import { LaunchError } from '../src/metadata.js';

function baseTransaction(overrides: {
  slot?: number;
  preBalances?: unknown;
  postBalances?: unknown;
  innerInstructions?: unknown;
  keys?: PublicKey[];
  fee?: unknown;
  loadedAddresses?: { writable?: PublicKey[]; readonly?: PublicKey[] };
} = {}) {
  const payer = Keypair.generate().publicKey;
  const program = Keypair.generate().publicKey;
  const staticKeys = overrides.keys ?? [payer, program];
  // web3.js concatenates static keys, lookup-loaded writable keys, then
  // lookup-loaded readonly keys, and the adapter zips balances across
  // the whole list.
  const allKeys = [
    ...staticKeys,
    ...(overrides.loadedAddresses?.writable ?? []),
    ...(overrides.loadedAddresses?.readonly ?? []),
  ];
  return {
    slot: overrides.slot ?? 42,
    transaction: {
      signatures: ['sig1'],
      message: {
        getAccountKeys: () => ({
          length: allKeys.length,
          get: (index: number) => allKeys[index],
        }),
        compiledInstructions: [
          { programIdIndex: 1, accountKeyIndexes: [0], data: new Uint8Array([1, 2, 3]) },
        ],
        isAccountSigner: (index: number) => index === 0,
        isAccountWritable: (index: number) => index === 0,
      },
    },
    meta: {
      err: null,
      fee: 'fee' in overrides ? overrides.fee : 5000,
      loadedAddresses: overrides.loadedAddresses,
      preBalances: 'preBalances' in overrides ? overrides.preBalances : allKeys.map((_, index) => (index === 0 ? 100_000 : 1)),
      postBalances: 'postBalances' in overrides ? overrides.postBalances : allKeys.map((_, index) => (index === 0 ? 95_000 : 1)),
      innerInstructions: overrides.innerInstructions,
    },
  };
}

describe('createEconomyRpcAdapter malformed RPC payload guards', () => {
  it('rejects non-safe-integer or negative slots and non-array value in getSignatureStatus with LaunchError', async () => {
    for (const slot of [Number.NaN, Number.POSITIVE_INFINITY, -1, 12.5]) {
      const adapter = createEconomyRpcAdapter({
        getSignatureStatuses: async () => ({ value: [{ confirmationStatus: 'finalized', err: null, slot }] }),
      } as unknown as Connection);
      await expect(adapter.getSignatureStatus('sig')).rejects.toThrowError(LaunchError);
      await expect(adapter.getSignatureStatus('sig')).rejects.toMatchObject({ code: 'INVALID_STATUS_SLOT' });
    }
    const badResult = createEconomyRpcAdapter({
      getSignatureStatuses: async () => ({ value: null }),
    } as unknown as Connection);
    await expect(badResult.getSignatureStatus('sig')).rejects.toMatchObject({ code: 'INVALID_SIGNATURE_STATUS' });
  });

  it('rejects invalid slots, non-array balance arrays, invalid inner instruction indices, and malformed base58 data with LaunchError', async () => {
    for (const slot of [Number.NaN, Number.POSITIVE_INFINITY, -1, 4.25]) {
      const adapter = createEconomyRpcAdapter({
        getTransaction: async () => baseTransaction({ slot }),
      } as unknown as Connection);
      await expect(adapter.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_SLOT' });
    }

    const missingBalances = createEconomyRpcAdapter({
      getTransaction: async () => baseTransaction({ preBalances: undefined }),
    } as unknown as Connection);
    await expect(missingBalances.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'INCOMPLETE_TRANSACTION_BALANCES' });

    const badGroupIndex = createEconomyRpcAdapter({
      getTransaction: async () =>
        baseTransaction({
          innerInstructions: [{ index: -1, instructions: [{ programIdIndex: 1, accounts: [0], data: '11' }] }],
        }),
    } as unknown as Connection);
    await expect(badGroupIndex.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_INNER_INSTRUCTION' });

    for (const badData of ['0OIl', null, 123]) {
      const badInnerData = createEconomyRpcAdapter({
        getTransaction: async () =>
          baseTransaction({
            innerInstructions: [{ index: 0, instructions: [{ programIdIndex: 1, accounts: [0], data: badData }] }],
          }),
      } as unknown as Connection);
      await expect(badInnerData.getFeeTransaction('sig')).rejects.toThrowError(LaunchError);
      await expect(badInnerData.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_INNER_INSTRUCTION_DATA' });
    }
  });

  it('rejects out-of-range or duplicate inner-instruction group indices and non-integer account indices', async () => {
    const outOfRangeGroup = createEconomyRpcAdapter({
      getTransaction: async () =>
        baseTransaction({
          innerInstructions: [{ index: 1, instructions: [{ programIdIndex: 1, accounts: [0], data: '11' }] }],
        }),
    } as unknown as Connection);
    await expect(outOfRangeGroup.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_INNER_INSTRUCTION' });

    const duplicateGroup = createEconomyRpcAdapter({
      getTransaction: async () =>
        baseTransaction({
          innerInstructions: [
            { index: 0, instructions: [{ programIdIndex: 1, accounts: [0], data: '11' }] },
            { index: 0, instructions: [{ programIdIndex: 1, accounts: [0], data: '11' }] },
          ],
        }),
    } as unknown as Connection);
    await expect(duplicateGroup.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_INNER_INSTRUCTION' });

    const stringAccountIndex = createEconomyRpcAdapter({
      getTransaction: async () => {
        const tx = baseTransaction({
          innerInstructions: [{ index: 0, instructions: [{ programIdIndex: '1', accounts: ['0'], data: '11' }] }],
        });
        const keys = [Keypair.generate().publicKey, Keypair.generate().publicKey];
        tx.transaction.message.getAccountKeys = () => ({
          length: 2,
          get: (index: number) => keys[index as unknown as number],
        });
        return tx;
      },
    } as unknown as Connection);
    await expect(stringAccountIndex.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MISSING_TRANSACTION_ACCOUNT' });
  });

  it('rejects array signature-status entries and unknown confirmationStatus values like the launch adapter', async () => {
    const arrayEntry: any = [];
    arrayEntry.err = null;
    arrayEntry.slot = 42;
    arrayEntry.confirmationStatus = 'finalized';
    const arrayStatus = createEconomyRpcAdapter({
      getSignatureStatuses: async () => ({ value: [arrayEntry] }),
    } as unknown as Connection);
    await expect(arrayStatus.getSignatureStatus('sig')).rejects.toMatchObject({ code: 'INVALID_SIGNATURE_STATUS' });
    for (const confirmationStatus of ['bogus', 'Finalized', 123, {}]) {
      const adapter = createEconomyRpcAdapter({
        getSignatureStatuses: async () => ({ value: [{ confirmationStatus, err: null, slot: 42 }] }),
      } as unknown as Connection);
      await expect(adapter.getSignatureStatus('sig')).rejects.toMatchObject({ name: 'LaunchError', code: 'INVALID_SIGNATURE_STATUS' });
    }
    for (const confirmationStatus of ['processed', 'confirmed', 'finalized', null, undefined]) {
      const adapter = createEconomyRpcAdapter({
        getSignatureStatuses: async () => ({ value: [{ confirmationStatus, err: null, slot: 42 }] }),
      } as unknown as Connection);
      await expect(adapter.getSignatureStatus('sig')).resolves.toEqual({ confirmation_status: confirmationStatus ?? null, err: null, slot: 42 });
    }
  });

  it('guards missing err fields and malformed transaction signatures', async () => {
    const missingStatusErr = createEconomyRpcAdapter({
      getSignatureStatuses: async () => ({ value: [{ confirmationStatus: 'finalized', slot: 42 }] }),
    } as unknown as Connection);
    await expect(missingStatusErr.getSignatureStatus('sig')).rejects.toMatchObject({ code: 'INVALID_SIGNATURE_STATUS' });

    const missingMetaErr = createEconomyRpcAdapter({
      getTransaction: async () => {
        const tx = baseTransaction();
        delete (tx.meta as Record<string, unknown>).err;
        return tx;
      },
    } as unknown as Connection);
    await expect(missingMetaErr.getFeeTransaction('sig')).resolves.toBeNull();

    const emptySignatures = createEconomyRpcAdapter({
      getTransaction: async () => {
        const tx = baseTransaction();
        tx.transaction.signatures = [];
        return tx;
      },
    } as unknown as Connection);
    await expect(emptySignatures.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_SIGNATURES' });
  });

  it('refuses a fee transaction whose account keys repeat an address', async () => {
    const adapterFor = (overrides: Parameters<typeof baseTransaction>[0]) =>
      createEconomyRpcAdapter({ getTransaction: async () => baseTransaction(overrides) } as unknown as Connection);
    const payer = Keypair.generate().publicKey;
    const program = Keypair.generate().publicKey;
    const other = Keypair.generate().publicKey;

    // Genuine unique keys resolve unchanged, balances in key order.
    const unique = await adapterFor({ keys: [payer, program, other] }).getFeeTransaction('sig');
    expect(unique?.fee_payer).toBe(payer.toBase58());
    expect(unique?.balances.map((balance) => balance.address)).toEqual([
      payer.toBase58(),
      program.toBase58(),
      other.toBase58(),
    ]);

    // A repeated static key refuses instead of serving two balance
    // rows for one account, whether or not any instruction references
    // the repeated index.
    await expect(adapterFor({ keys: [payer, program, payer] }).getFeeTransaction('sig')).rejects.toMatchObject({
      code: 'DUPLICATE_TRANSACTION_ACCOUNT',
    });
    await expect(adapterFor({ keys: [payer, payer] }).getFeeTransaction('sig')).rejects.toMatchObject({
      code: 'DUPLICATE_TRANSACTION_ACCOUNT',
    });

    // Equality is by address value, not object identity: a distinct
    // PublicKey carrying the same address is still a repeat.
    await expect(
      adapterFor({ keys: [payer, new PublicKey(payer.toBase58())] }).getFeeTransaction('sig'),
    ).rejects.toMatchObject({ code: 'DUPLICATE_TRANSACTION_ACCOUNT' });

    // A lookup-loaded key repeating a static key refuses too, as does
    // a loaded key repeating another loaded key.
    await expect(
      adapterFor({ keys: [payer, program], loadedAddresses: { writable: [payer], readonly: [] } }).getFeeTransaction('sig'),
    ).rejects.toMatchObject({ code: 'DUPLICATE_TRANSACTION_ACCOUNT' });
    await expect(
      adapterFor({ keys: [payer, program], loadedAddresses: { writable: [other], readonly: [other] } }).getFeeTransaction('sig'),
    ).rejects.toMatchObject({ code: 'DUPLICATE_TRANSACTION_ACCOUNT' });

    // Existing refusals keep precedence over the uniqueness binding:
    // an unsafe fee and incomplete balances refuse with their own
    // codes even when the keys also repeat.
    await expect(adapterFor({ keys: [payer, payer], fee: 1.5 }).getFeeTransaction('sig')).rejects.toMatchObject({
      code: 'UNSAFE_RPC_LAMPORT_AMOUNT',
    });
    await expect(adapterFor({ keys: [payer, payer], preBalances: undefined }).getFeeTransaction('sig')).rejects.toMatchObject({
      code: 'INCOMPLETE_TRANSACTION_BALANCES',
    });
  });
});
