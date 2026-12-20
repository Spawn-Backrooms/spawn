import { describe, expect, it } from 'vitest';
import { Keypair, type Connection } from '@solana/web3.js';
import { createEconomyRpcAdapter } from '../src/economy/rpc.js';
import { LaunchError } from '../src/metadata.js';

function baseTransaction(overrides: {
  slot?: number;
  preBalances?: unknown;
  postBalances?: unknown;
  innerInstructions?: unknown;
  signatures?: string[];
  keyCount?: number;
  isAccountWritable?: (index: number) => boolean;
  loadedAddresses?: unknown;
  fee?: number;
} = {}) {
  const keyCount = overrides.keyCount ?? 2;
  const keys = Array.from({ length: keyCount }, () => Keypair.generate().publicKey);
  return {
    slot: overrides.slot ?? 42,
    transaction: {
      signatures: 'signatures' in overrides ? overrides.signatures : ['sig1'],
      message: {
        getAccountKeys: () => ({
          length: keyCount,
          get: (index: number) => keys[index],
        }),
        compiledInstructions: [
          { programIdIndex: keyCount - 1, accountKeyIndexes: [0], data: new Uint8Array([1, 2, 3]) },
        ],
        isAccountSigner: (index: number) => index < (overrides.signatures ?? ['sig1']).length,
        isAccountWritable: overrides.isAccountWritable ?? ((index: number) => index === 0),
      },
    },
    meta: {
      err: null,
      fee: 'fee' in overrides ? overrides.fee : 5000,
      loadedAddresses: overrides.loadedAddresses,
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
      const balances = Array.from({ length: count }, () => 1);
      const tx = baseTransaction({ preBalances: balances, postBalances: balances });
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
        getTransaction: async () => baseTransaction({ fee, signatures }),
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

  it('binds the writable flags to the message header counts', async () => {
    const balances = (keyCount: number) => ({
      preBalances: Array.from({ length: keyCount }, () => 100_000),
      postBalances: Array.from({ length: keyCount }, (_, index) => (index === 0 ? 95_000 : 100_000)),
    });
    const forged: Array<Parameters<typeof baseTransaction>[0]> = [
      // fee payer marked readonly: the runtime sanitize step requires
      // numReadonlySignedAccounts < numRequiredSignatures
      { isAccountWritable: () => false },
      // writable signer after a readonly signer
      { keyCount: 4, signatures: ['sig1', 'sig2', 'sig3'], isAccountWritable: (index: number) => index === 0 || index === 2, fee: 15_000, ...balances(4) },
      // writable key after a readonly unsigned key, no lookups loaded
      { keyCount: 3, isAccountWritable: (index: number) => index !== 1, ...balances(3) },
      // writable key in the readonly tail
      { keyCount: 4, isAccountWritable: (index: number) => index !== 2, ...balances(4) },
      // lookup-loaded writable key marked readonly
      {
        keyCount: 4,
        isAccountWritable: (index: number) => index === 0,
        loadedAddresses: { writable: [Keypair.generate().publicKey], readonly: [Keypair.generate().publicKey] },
        ...balances(4),
      },
      // lookup-loaded readonly key marked writable
      {
        keyCount: 4,
        isAccountWritable: (index: number) => index !== 1,
        loadedAddresses: { writable: [Keypair.generate().publicKey], readonly: [Keypair.generate().publicKey] },
        ...balances(4),
      },
      // more signatures than account keys
      { signatures: ['sig1', 'sig2', 'sig3'], isAccountWritable: () => true, fee: 15_000 },
      // loaded counts leave fewer static keys than signers
      {
        keyCount: 3,
        signatures: ['sig1', 'sig2'],
        isAccountWritable: () => true,
        fee: 10_000,
        loadedAddresses: { writable: [Keypair.generate().publicKey, Keypair.generate().publicKey], readonly: [] },
        ...balances(3),
      },
      // malformed loadedAddresses cannot bind the loaded regions
      { loadedAddresses: 'loaded' },
    ];
    for (const overrides of forged) {
      const adapter = createEconomyRpcAdapter({
        getTransaction: async () => baseTransaction(overrides),
      } as unknown as Connection);
      await expect(adapter.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    }
    const valid: Array<Parameters<typeof baseTransaction>[0]> = [
      // readonly second signer, writable unsigned, readonly unsigned
      { keyCount: 4, signatures: ['sig1', 'sig2'], isAccountWritable: (index: number) => index === 0 || index === 2, fee: 10_000, ...balances(4) },
      // every key writable
      { keyCount: 3, isAccountWritable: () => true, ...balances(3) },
      // lookup-loaded writable then readonly after the static keys
      {
        keyCount: 5,
        isAccountWritable: (index: number) => index === 0 || index === 1 || index === 3,
        loadedAddresses: { writable: [Keypair.generate().publicKey], readonly: [Keypair.generate().publicKey] },
        ...balances(5),
      },
    ];
    for (const overrides of valid) {
      const adapter = createEconomyRpcAdapter({
        getTransaction: async () => baseTransaction(overrides),
      } as unknown as Connection);
      await expect(adapter.getFeeTransaction('sig')).resolves.toMatchObject({ network_fee_lamports: String(overrides.fee ?? 5000) });
    }
    // Existing refusals keep precedence over the writable binding.
    const unsafeFee = createEconomyRpcAdapter({
      getTransaction: async () => baseTransaction({ isAccountWritable: () => false, fee: -1 }),
    } as unknown as Connection);
    await expect(unsafeFee.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'UNSAFE_RPC_LAMPORT_AMOUNT' });
    const incomplete = createEconomyRpcAdapter({
      getTransaction: async () => baseTransaction({ isAccountWritable: () => false, preBalances: [100_000] }),
    } as unknown as Connection);
    await expect(incomplete.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'INCOMPLETE_TRANSACTION_BALANCES' });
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
