import { describe, expect, it } from 'vitest';
import { Keypair, PublicKey, type Connection } from '@solana/web3.js';
import { createEconomyRpcAdapter } from '../src/economy/rpc.js';
import { LaunchError } from '../src/metadata.js';

function baseTransaction(overrides: {
  slot?: number;
  fee?: unknown;
  signatures?: unknown;
  keys?: PublicKey[];
  keyCount?: number;
  isAccountSigner?: (index: number) => boolean;
  isAccountWritable?: (index: number) => boolean;
  loadedAddresses?: unknown;
  preBalances?: unknown;
  postBalances?: unknown;
  innerInstructions?: unknown;
} = {}) {
  const fee = 'fee' in overrides ? overrides.fee : 5000;
  const signatures = ('signatures' in overrides ? overrides.signatures : ['sig1']) as string[];
  // web3.js lists static keys, then loaded writable keys, then loaded
  // readonly ones. `keys` names the static part, `keyCount` the whole list.
  const loaded = (overrides.loadedAddresses ?? {}) as { writable?: PublicKey[]; readonly?: PublicKey[] };
  const keys = overrides.keyCount !== undefined
    ? Array.from({ length: overrides.keyCount }, () => Keypair.generate().publicKey)
    : [...(overrides.keys ?? [Keypair.generate().publicKey, Keypair.generate().publicKey]),
        ...(loaded.writable ?? []), ...(loaded.readonly ?? [])];
  const staticCount = keys.length - (loaded.writable?.length ?? 0) - (loaded.readonly?.length ?? 0);
  return {
    slot: overrides.slot ?? 42,
    transaction: {
      signatures,
      message: {
        getAccountKeys: () => ({
          length: keys.length,
          get: (index: number) => keys[index],
        }),
        compiledInstructions: [
          { programIdIndex: 1, accountKeyIndexes: [0], data: new Uint8Array([1, 2, 3]) },
        ],
        isAccountSigner: overrides.isAccountSigner ?? ((index: number) => index < signatures.length),
        isAccountWritable: overrides.isAccountWritable ?? ((index: number) =>
          index === 0 || (index >= staticCount && index < staticCount + (loaded.writable?.length ?? 0))),
      },
    },
    meta: {
      err: null,
      fee,
      loadedAddresses: overrides.loadedAddresses,
      preBalances: 'preBalances' in overrides ? overrides.preBalances : keys.map((_, index) => (index === 0 ? 100_000 : 1)),
      postBalances: 'postBalances' in overrides ? overrides.postBalances
        : keys.map((_, index) => (index === 0 ? 100_000 - Number(fee) : 1)),
      innerInstructions: overrides.innerInstructions,
    },
  };
}

const adapterFor = (overrides: Parameters<typeof baseTransaction>[0]) =>
  createEconomyRpcAdapter({ getTransaction: async () => baseTransaction(overrides) } as unknown as Connection);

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
      await expect(adapter.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_SLOT' });
    }

    const missingBalances = createEconomyRpcAdapter({
      getTransaction: async () => baseTransaction({ preBalances: undefined }),
    } as unknown as Connection);
    await expect(missingBalances.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'INCOMPLETE_TRANSACTION_BALANCES' });

    const badGroupIndex = createEconomyRpcAdapter({
      getTransaction: async () =>
        baseTransaction({
          innerInstructions: [{ index: -1, instructions: [{ programIdIndex: 1, accounts: [0], data: '11' }] }],
        }),
    } as unknown as Connection);
    await expect(badGroupIndex.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_INNER_INSTRUCTION' });

    for (const badData of ['0OIl', null, 123]) {
      const badInnerData = createEconomyRpcAdapter({
        getTransaction: async () =>
          baseTransaction({
            innerInstructions: [{ index: 0, instructions: [{ programIdIndex: 1, accounts: [0], data: badData }] }],
          }),
      } as unknown as Connection);
      await expect(badInnerData.getFeeTransaction('sig1')).rejects.toThrowError(LaunchError);
      await expect(badInnerData.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_INNER_INSTRUCTION_DATA' });
    }
  });

  it('refuses fee transactions beyond Solana wire bounds on account keys and instruction data', async () => {
    const withKeys = (count: number) => {
      const keys = Array.from({ length: count }, () => Keypair.generate().publicKey);
      const balances = Array.from({ length: count }, () => 1);
      const tx = baseTransaction({ preBalances: balances.map(() => 5001), postBalances: balances.map((_, index) => (index === 0 ? 1 : 5001)) });
      tx.transaction.message.getAccountKeys = () => ({
        length: count,
        get: (index: number) => keys[index],
      });
      return tx;
    };
    const tooManyKeys = createEconomyRpcAdapter({
      getTransaction: async () => withKeys(257),
    } as unknown as Connection);
    await expect(tooManyKeys.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    const maxKeys = createEconomyRpcAdapter({
      getTransaction: async () => withKeys(256),
    } as unknown as Connection);
    const maxDto = await maxKeys.getFeeTransaction('sig1');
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
    await expect(oversizeData.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    const maxData = createEconomyRpcAdapter({
      getTransaction: async () => withData(1232),
    } as unknown as Connection);
    const maxDataDto = await maxData.getFeeTransaction('sig1');
    expect(maxDataDto?.instructions[0]?.data_base64).toBe(Buffer.from(new Uint8Array(1232).fill(7)).toString('base64'));
  });

  it('rejects out-of-range or duplicate inner-instruction group indices and non-integer account indices', async () => {
    const outOfRangeGroup = createEconomyRpcAdapter({
      getTransaction: async () =>
        baseTransaction({
          innerInstructions: [{ index: 1, instructions: [{ programIdIndex: 1, accounts: [0], data: '11' }] }],
        }),
    } as unknown as Connection);
    await expect(outOfRangeGroup.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_INNER_INSTRUCTION' });

    const duplicateGroup = createEconomyRpcAdapter({
      getTransaction: async () =>
        baseTransaction({
          innerInstructions: [
            { index: 0, instructions: [{ programIdIndex: 1, accounts: [0], data: '11' }] },
            { index: 0, instructions: [{ programIdIndex: 1, accounts: [0], data: '11' }] },
          ],
        }),
    } as unknown as Connection);
    await expect(duplicateGroup.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_INNER_INSTRUCTION' });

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
    await expect(stringAccountIndex.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MISSING_TRANSACTION_ACCOUNT' });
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
      await expect(adapter.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_FEE' });
    }
    const twoSignatures = createEconomyRpcAdapter({
      getTransaction: async () => baseTransaction({ fee: 9999, signatures: ['sig1', 'sig2'] }),
    } as unknown as Connection);
    await expect(twoSignatures.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_FEE' });

    for (const [fee, signatures] of [[5000, ['sig1']], [12345, ['sig1']], [10000, ['sig1', 'sig2']]] as const) {
      const adapter = createEconomyRpcAdapter({
        getTransaction: async () => baseTransaction({ fee, signatures }),
      } as unknown as Connection);
      await expect(adapter.getFeeTransaction('sig1')).resolves.toMatchObject({ network_fee_lamports: String(fee) });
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
    await expect(missingMetaErr.getFeeTransaction('sig1')).resolves.toBeNull();

    const emptySignatures = createEconomyRpcAdapter({
      getTransaction: async () => {
        const tx = baseTransaction();
        tx.transaction.signatures = [];
        return tx;
      },
    } as unknown as Connection);
    await expect(emptySignatures.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_SIGNATURES' });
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
    await expect(manyInstructions.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });

    const manyIndexes = createEconomyRpcAdapter({
      getTransaction: async () => {
        const tx = baseTransaction();
        tx.transaction.message.compiledInstructions = [
          { programIdIndex: 1, accountKeyIndexes: Array.from({ length: 1233 }, () => 0), data: new Uint8Array([1]) },
        ];
        return tx;
      },
    } as unknown as Connection);
    await expect(manyIndexes.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });

    const atBounds = createEconomyRpcAdapter({
      getTransaction: async () => {
        const tx = baseTransaction();
        tx.transaction.message.compiledInstructions = Array.from({ length: 410 }, () => ({ ...ix }));
        return tx;
      },
    } as unknown as Connection);
    await expect(atBounds.getFeeTransaction('sig1')).resolves.toMatchObject({ slot: 42 });
  });

  it('binds the signer set to the signature count', async () => {
    const forged: Array<{ signatures?: string[]; fee?: number; isAccountSigner: (index: number) => boolean }> = [
      // fee payer marked non-signer
      { isAccountSigner: (index: number) => index === 1 },
      // no signers at all
      { isAccountSigner: () => false },
      // signer beyond the signature count
      { isAccountSigner: () => true },
      // two signatures but only the fee payer marked signer
      { signatures: ['sig1', 'sig2'], fee: 10_000, isAccountSigner: (index: number) => index === 0 },
      // more signatures than account keys
      { signatures: ['sig1', 'sig2', 'sig3'], fee: 15_000, isAccountSigner: () => true },
    ];
    for (const overrides of forged) {
      const adapter = createEconomyRpcAdapter({
        getTransaction: async () => baseTransaction(overrides),
      } as unknown as Connection);
      await expect(adapter.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    }
    const twoSigners = createEconomyRpcAdapter({
      getTransaction: async () => baseTransaction({ signatures: ['sig1', 'sig2'], fee: 10_000, isAccountSigner: (index: number) => index < 2 }),
    } as unknown as Connection);
    await expect(twoSigners.getFeeTransaction('sig1')).resolves.toMatchObject({ signatures: ['sig1', 'sig2'] });
  });

  it('accepts balance sheets whose net change is exactly the fee', async () => {
    // Payer funds a 100-lamport transfer and the 5000 fee: net change -5000.
    const transfer = await adapterFor({ postBalances: [94_900, 101] }).getFeeTransaction('sig1');
    expect(transfer?.network_fee_lamports).toBe('5000');
    expect(transfer?.balances.map((balance) => balance.post_lamports)).toEqual(['94900', '101']);
    // A larger fee with the matching debit conserves too.
    await expect(adapterFor({ fee: 6000, postBalances: [93_900, 101] }).getFeeTransaction('sig1')).resolves.not.toBeNull();
  });

  it('rejects balance sheets that invent or hide lamports', async () => {
    // Inflated recipient post: a 100-lamport credit funded by nothing.
    await expect(adapterFor({ postBalances: [95_000, 101] }).getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    // Deflated payer post: 100 lamports destroyed beyond the fee.
    await expect(adapterFor({ postBalances: [94_900, 1] }).getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    // Fee misstated by one lamport in either direction.
    await expect(adapterFor({ fee: 6000, postBalances: [95_000, 1] }).getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    await expect(adapterFor({ fee: 5001, postBalances: [95_000, 1] }).getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    // Zero fee is below the protocol base fee.
    await expect(adapterFor({ fee: 0 }).getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_FEE' });
  });

  it('keeps existing refusals ahead of the conservation check', async () => {
    // Unsafe balances still fail as unsafe, not as non-conserving.
    await expect(adapterFor({ postBalances: [94_900, Number.MAX_SAFE_INTEGER + 1] }).getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'UNSAFE_RPC_LAMPORT_AMOUNT' });
    // Malformed inner instructions still fail first.
    await expect(
      adapterFor({
        postBalances: [95_000, 101],
        innerInstructions: [{ index: -1, instructions: [{ programIdIndex: 1, accounts: [0], data: '11' }] }],
      }).getFeeTransaction('sig1'),
    ).rejects.toMatchObject({ code: 'MALFORMED_INNER_INSTRUCTION' });
  });

  it('binds the writable flags to the message header counts', async () => {
    const balances = (keyCount: number, fee = 5000) => ({
      preBalances: Array.from({ length: keyCount }, () => 100_000),
      postBalances: Array.from({ length: keyCount }, (_, index) => (index === 0 ? 100_000 - fee : 100_000)),
    });
    const forged: Array<Parameters<typeof baseTransaction>[0]> = [
      // fee payer marked readonly: the runtime sanitize step requires
      // numReadonlySignedAccounts < numRequiredSignatures
      { isAccountWritable: () => false },
      // writable signer after a readonly signer
      { keyCount: 4, signatures: ['sig1', 'sig2', 'sig3'], isAccountWritable: (index: number) => index === 0 || index === 2, fee: 15_000, ...balances(4, 15_000) },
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
        ...balances(3, 10_000),
      },
      // malformed loadedAddresses cannot bind the loaded regions
      { loadedAddresses: 'loaded' },
    ];
    for (const overrides of forged) {
      const adapter = createEconomyRpcAdapter({
        getTransaction: async () => baseTransaction(overrides),
      } as unknown as Connection);
      await expect(adapter.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'MALFORMED_TRANSACTION_MESSAGE' });
    }
    const valid: Array<Parameters<typeof baseTransaction>[0]> = [
      // readonly second signer, writable unsigned, readonly unsigned
      { keyCount: 4, signatures: ['sig1', 'sig2'], isAccountWritable: (index: number) => index === 0 || index === 2, fee: 10_000, ...balances(4, 10_000) },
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
      await expect(adapter.getFeeTransaction('sig1')).resolves.toMatchObject({ network_fee_lamports: String(overrides?.fee ?? 5000) });
    }
    // Existing refusals keep precedence over the writable binding.
    const unsafeFee = createEconomyRpcAdapter({
      getTransaction: async () => baseTransaction({ isAccountWritable: () => false, fee: -1 }),
    } as unknown as Connection);
    await expect(unsafeFee.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'UNSAFE_RPC_LAMPORT_AMOUNT' });
    const incomplete = createEconomyRpcAdapter({
      getTransaction: async () => baseTransaction({ isAccountWritable: () => false, preBalances: [100_000] }),
    } as unknown as Connection);
    await expect(incomplete.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'INCOMPLETE_TRANSACTION_BALANCES' });
  });

  it('binds the returned transaction to the requested signature', async () => {
    const adapterFor = (mutate?: (tx: ReturnType<typeof baseTransaction>) => void) =>
      createEconomyRpcAdapter({
        getTransaction: async () => {
          const tx = baseTransaction();
          mutate?.(tx);
          return tx;
        },
      } as unknown as Connection);

    // The fixture transaction carries first signature 'sig1': asking for
    // it resolves, asking for anything else refuses instead of serving
    // this transaction as another signature's observation.
    await expect(adapterFor().getFeeTransaction('sig1')).resolves.toMatchObject({ signatures: ['sig1'] });
    await expect(adapterFor().getFeeTransaction('sig')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_SIGNATURES' });
    await expect(adapterFor().getFeeTransaction('SIG1')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_SIGNATURES' });

    // Only the first signature is the transaction identity: a
    // multi-signer transaction resolves under its first signature and
    // refuses under a later one.
    const multiSigner = (tx: ReturnType<typeof baseTransaction>) => {
      tx.transaction.signatures = ['sig1', 'sig2'];
      tx.transaction.message.isAccountSigner = (index: number) => index < 2;
      tx.meta.fee = 10_000;
      tx.meta.postBalances = [90_000, 1];
    };
    await expect(adapterFor(multiSigner).getFeeTransaction('sig1')).resolves.toMatchObject({ signatures: ['sig1', 'sig2'] });
    await expect(adapterFor(multiSigner).getFeeTransaction('sig2')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_SIGNATURES' });

    // Existing refusals keep precedence over the identity binding: an
    // unsafe fee and incomplete balances refuse with their own codes
    // even when the signature also mismatches.
    const unsafeFee = (tx: ReturnType<typeof baseTransaction>) => {
      tx.meta.fee = 1.5;
    };
    await expect(adapterFor(unsafeFee).getFeeTransaction('sig')).rejects.toMatchObject({ code: 'UNSAFE_RPC_LAMPORT_AMOUNT' });
    const incomplete = createEconomyRpcAdapter({
      getTransaction: async () => baseTransaction({ preBalances: undefined }),
    } as unknown as Connection);
    await expect(incomplete.getFeeTransaction('sig')).rejects.toMatchObject({ code: 'INCOMPLETE_TRANSACTION_BALANCES' });
  });

  it('refuses a fee transaction whose account keys repeat an address', async () => {
    const adapterFor = (overrides: Parameters<typeof baseTransaction>[0]) =>
      createEconomyRpcAdapter({ getTransaction: async () => baseTransaction(overrides) } as unknown as Connection);
    const payer = Keypair.generate().publicKey;
    const program = Keypair.generate().publicKey;
    const other = Keypair.generate().publicKey;

    // Genuine unique keys resolve unchanged, balances in key order.
    const unique = await adapterFor({ keys: [payer, program, other] }).getFeeTransaction('sig1');
    expect(unique?.fee_payer).toBe(payer.toBase58());
    expect(unique?.balances.map((balance) => balance.address)).toEqual([
      payer.toBase58(),
      program.toBase58(),
      other.toBase58(),
    ]);

    // A repeated static key refuses instead of serving two balance
    // rows for one account, whether or not any instruction references
    // the repeated index.
    await expect(adapterFor({ keys: [payer, program, payer] }).getFeeTransaction('sig1')).rejects.toMatchObject({
      code: 'DUPLICATE_TRANSACTION_ACCOUNT',
    });
    await expect(adapterFor({ keys: [payer, payer] }).getFeeTransaction('sig1')).rejects.toMatchObject({
      code: 'DUPLICATE_TRANSACTION_ACCOUNT',
    });

    // Equality is by address value, not object identity: a distinct
    // PublicKey carrying the same address is still a repeat.
    await expect(
      adapterFor({ keys: [payer, new PublicKey(payer.toBase58())] }).getFeeTransaction('sig1'),
    ).rejects.toMatchObject({ code: 'DUPLICATE_TRANSACTION_ACCOUNT' });

    // A lookup-loaded key repeating a static key refuses too, as does
    // a loaded key repeating another loaded key.
    await expect(
      adapterFor({ keys: [payer, program], loadedAddresses: { writable: [payer], readonly: [] } }).getFeeTransaction('sig1'),
    ).rejects.toMatchObject({ code: 'DUPLICATE_TRANSACTION_ACCOUNT' });
    await expect(
      adapterFor({ keys: [payer, program], loadedAddresses: { writable: [other], readonly: [other] } }).getFeeTransaction('sig1'),
    ).rejects.toMatchObject({ code: 'DUPLICATE_TRANSACTION_ACCOUNT' });

    // Existing refusals keep precedence over the uniqueness binding:
    // an unsafe fee and incomplete balances refuse with their own
    // codes even when the keys also repeat.
    await expect(adapterFor({ keys: [payer, payer], fee: 1.5 }).getFeeTransaction('sig1')).rejects.toMatchObject({
      code: 'UNSAFE_RPC_LAMPORT_AMOUNT',
    });
    await expect(adapterFor({ keys: [payer, payer], preBalances: undefined }).getFeeTransaction('sig1')).rejects.toMatchObject({
      code: 'INCOMPLETE_TRANSACTION_BALANCES',
    });
  });

  it('refuses a fee transaction whose signatures repeat', async () => {
    const duplicated = createEconomyRpcAdapter({
      getTransaction: async () => {
        const tx = baseTransaction();
        tx.transaction.signatures = ['sig1', 'sig1'];
        tx.transaction.message.isAccountSigner = (index: number) => index < 2;
        return tx;
      },
    } as unknown as Connection);
    await expect(duplicated.getFeeTransaction('sig1')).rejects.toMatchObject({ code: 'INVALID_TRANSACTION_SIGNATURES' });
    const distinct = createEconomyRpcAdapter({
      getTransaction: async () => {
        const tx = baseTransaction();
        tx.transaction.signatures = ['sig1', 'sig2'];
        tx.transaction.message.isAccountSigner = (index: number) => index < 2;
        tx.meta.fee = 10_000;
        tx.meta.postBalances = [90_000, 1];
        return tx;
      },
    } as unknown as Connection);
    await expect(distinct.getFeeTransaction('sig1')).resolves.toMatchObject({ signatures: ['sig1', 'sig2'] });
  });

  it('fails closed with LaunchError when message accessors throw instead of leaking raw errors', async () => {
    const throwing: Array<(tx: ReturnType<typeof baseTransaction>) => void> = [
      // web3.js MessageV0.getAccountKeys throws a plain Error when
      // address table lookups were not resolved
      (tx) => {
        tx.transaction.message.getAccountKeys = () => {
          throw new Error('Failed to get account keys because address table lookups were not resolved');
        };
      },
      (tx) => {
        tx.transaction.message.getAccountKeys = () => ({
          length: 2,
          get: () => {
            throw new TypeError('hostile keys.get');
          },
        });
      },
      (tx) => {
        tx.transaction.message.isAccountSigner = () => {
          throw new RangeError('hostile isAccountSigner');
        };
      },
      (tx) => {
        tx.transaction.message.isAccountWritable = () => {
          throw 'hostile isAccountWritable';
        };
      },
      // a throwing getter on the accessor itself must fail closed too:
      // the property read happens before any call
      (tx) => {
        Object.defineProperty(tx.transaction.message, 'getAccountKeys', {
          get() {
            throw new Error('hostile getAccountKeys getter');
          },
        });
      },
      (tx) => {
        Object.defineProperty(tx.transaction.message, 'isAccountSigner', {
          get() {
            throw new Error('hostile isAccountSigner getter');
          },
        });
      },
      (tx) => {
        tx.transaction.message.getAccountKeys = () => ({
          get length(): number {
            throw new Error('hostile keys.length getter');
          },
          get: () => Keypair.generate().publicKey,
        });
      },
      (tx) => {
        tx.transaction.message.getAccountKeys = () =>
          ({
            length: 2,
            get: () => ({
              get toBase58(): () => string {
                throw new Error('hostile toBase58 getter');
              },
            }),
          }) as unknown as ReturnType<typeof tx.transaction.message.getAccountKeys>;
      },
    ];
    for (const mutate of throwing) {
      const adapter = createEconomyRpcAdapter({
        getTransaction: async () => {
          const tx = baseTransaction();
          mutate(tx);
          return tx;
        },
      } as unknown as Connection);
      await expect(adapter.getFeeTransaction('sig1')).rejects.toThrowError(LaunchError);
      await expect(adapter.getFeeTransaction('sig1')).rejects.toMatchObject({
        code: 'MALFORMED_TRANSACTION_MESSAGE',
      });
    }
  });
});
