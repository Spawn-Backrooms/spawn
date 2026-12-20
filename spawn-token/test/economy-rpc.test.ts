import { describe, expect, it } from 'vitest';
import { Keypair, type Connection } from '@solana/web3.js';
import { createEconomyRpcAdapter } from '../src/economy/rpc.js';
import { LaunchError } from '../src/metadata.js';

function baseTransaction(overrides: {
  slot?: number;
  fee?: unknown;
  signatures?: unknown;
  preBalances?: unknown;
  postBalances?: unknown;
  innerInstructions?: unknown;
} = {}) {
  const payer = Keypair.generate().publicKey;
  const program = Keypair.generate().publicKey;
  return {
    slot: overrides.slot ?? 42,
    transaction: {
      signatures: 'signatures' in overrides ? overrides.signatures : ['sig1'],
      message: {
        getAccountKeys: () => ({
          length: 2,
          get: (index: number) => (index === 0 ? payer : index === 1 ? program : undefined),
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
      loadedAddresses: undefined,
      preBalances: 'preBalances' in overrides ? overrides.preBalances : [100_000, 1],
      postBalances: 'postBalances' in overrides ? overrides.postBalances : [95_000, 1],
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

  it('refuses fee transactions beyond Solana wire bounds on account keys and instruction data', async () => {
    const withKeys = (count: number) => {
      const keys = Array.from({ length: count }, () => Keypair.generate().publicKey);
      const balances = Array.from({ length: count }, () => 100_000);
      const postBalances = balances.map((balance, index) => (index === 0 ? balance - 5000 : balance));
      const tx = baseTransaction({ preBalances: balances, postBalances });
      tx.transaction.message.getAccountKeys = () => ({
        length: count,
        get: (index: number) => keys[index],
      });
      return tx;
    };
    const tooManyKeys = createEconomyRpcAdapter({
      getTransaction: async () => withKeys(257),
    } as unknown as Connection);
    await expect(tooManyKeys.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    const maxKeys = createEconomyRpcAdapter({
      getTransaction: async () => withKeys(256),
    } as unknown as Connection);
    const maxDto = await maxKeys.getFeeTransaction('sig');
    expect(maxDto?.balances).toHaveLength(256);

    const withData = (length: number) => {
      const tx = baseTransaction();
      tx.transaction.message.compiledInstructions = [
        { programIdIndex: 1, accountKeyIndexes: [0], data: new Uint8Array(length).fill(7) },
      ];
      return tx;
    };
    const oversizeData = createEconomyRpcAdapter({
      getTransaction: async () => withData(1233),
    } as unknown as Connection);
    await expect(oversizeData.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    const maxData = createEconomyRpcAdapter({
      getTransaction: async () => withData(1232),
    } as unknown as Connection);
    const maxDataDto = await maxData.getFeeTransaction('sig');
    expect(maxDataDto?.instructions[0]?.data_base64).toBe(Buffer.from(new Uint8Array(1232).fill(7)).toString('base64'));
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

  it('refuses a network fee below the 5,000-lamport-per-signature base fee a landed transaction always pays', async () => {
    for (const fee of [0, 1, 4999]) {
      const adapter = createEconomyRpcAdapter({
        getTransaction: async () => baseTransaction({ fee }),
      } as unknown as Connection);
      await expect(adapter.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_FEE' });
    }
    const twoSignatures = createEconomyRpcAdapter({
      getTransaction: async () => baseTransaction({ fee: 9999, signatures: ['sig1', 'sig2'] }),
    } as unknown as Connection);
    await expect(twoSignatures.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_FEE' });

    for (const [fee, signatures] of [[5000, ['sig1']], [12345, ['sig1']], [10000, ['sig1', 'sig2']]] as const) {
      const adapter = createEconomyRpcAdapter({
        getTransaction: async () => baseTransaction({ fee, signatures, postBalances: [100_000 - fee, 1] }),
      } as unknown as Connection);
      await expect(adapter.getFeeTransaction('sig')).resolves.toMatchObject({ network_fee_lamports: String(fee) });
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

  it('refuses top-level instruction and account-index counts no 1,232-byte transaction can carry', async () => {
    const ix = { programIdIndex: 1, accountKeyIndexes: [0], data: new Uint8Array([1]) };
    const manyInstructions = createEconomyRpcAdapter({
      getTransaction: async () => {
        const tx = baseTransaction();
        tx.transaction.message.compiledInstructions = Array.from({ length: 411 }, () => ({ ...ix }));
        return tx;
      },
    } as unknown as Connection);
    await expect(manyInstructions.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });

    const manyIndexes = createEconomyRpcAdapter({
      getTransaction: async () => {
        const tx = baseTransaction();
        tx.transaction.message.compiledInstructions = [
          { programIdIndex: 1, accountKeyIndexes: Array.from({ length: 1233 }, () => 0), data: new Uint8Array([1]) },
        ];
        return tx;
      },
    } as unknown as Connection);
    await expect(manyIndexes.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });

    const atBounds = createEconomyRpcAdapter({
      getTransaction: async () => {
        const tx = baseTransaction();
        tx.transaction.message.compiledInstructions = Array.from({ length: 410 }, () => ({ ...ix }));
        return tx;
      },
    } as unknown as Connection);
    await expect(atBounds.getFeeTransaction('sig')).resolves.toMatchObject({ slot: 42 });
  });
});

describe('createEconomyRpcAdapter balance conservation', () => {
  const adapterFor = (overrides: Parameters<typeof baseTransaction>[0]) =>
    createEconomyRpcAdapter({ getTransaction: async () => baseTransaction(overrides) } as unknown as Connection);

  it('accepts balance sheets whose net change is exactly the fee', async () => {
    // Payer funds a 100-lamport transfer and the 5000 fee: net change -5000.
    const transfer = await adapterFor({ postBalances: [94_900, 101] }).getFeeTransaction('sig');
    expect(transfer?.network_fee_lamports).toBe('5000');
    expect(transfer?.balances.map((balance) => balance.post_lamports)).toEqual(['94900', '101']);
    // A larger fee with the matching debit conserves too.
    await expect(adapterFor({ fee: 6000, postBalances: [93_900, 101] }).getFeeTransaction('sig')).resolves.not.toBeNull();
  });

  it('rejects balance sheets that invent or hide lamports', async () => {
    // Inflated recipient post: a 100-lamport credit funded by nothing.
    await expect(adapterFor({ postBalances: [95_000, 101] }).getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    // Deflated payer post: 100 lamports destroyed beyond the fee.
    await expect(adapterFor({ postBalances: [94_900, 1] }).getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    // Fee misstated by one lamport in either direction.
    await expect(adapterFor({ fee: 6000 }).getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    await expect(adapterFor({ fee: 5001 }).getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    // Zero fee cannot cover a net debit.
    await expect(adapterFor({ fee: 0 }).getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
  });

  it('keeps existing refusals ahead of the conservation check', async () => {
    // Unsafe balances still fail as unsafe, not as non-conserving.
    await expect(adapterFor({ postBalances: [94_900, Number.MAX_SAFE_INTEGER + 1] }).getFeeTransaction('sig')).rejects.toMatchObject({ code: 'UNSAFE_RPC_LAMPORT_AMOUNT' });
    // Malformed inner instructions still fail first.
    await expect(
      adapterFor({
        postBalances: [95_000, 101],
        innerInstructions: [{ index: -1, instructions: [{ programIdIndex: 1, accounts: [0], data: '11' }] }],
      }).getFeeTransaction('sig'),
    ).rejects.toMatchObject({ code: 'MALFORMED_INNER_INSTRUCTION' });
  });
});
