import { describe, expect, it } from 'vitest';
import {
  creditsForLamports,
  formatSolAmount,
  lamportsForCredits,
  parseSolanaPayment,
  type SolanaInstruction,
  type SolanaTransaction,
} from './payments';

const recipient = '3ve9ypAnmiFvFk41PPfkHZxWH2dpDGmrFEZXHnJ8VQuh';
const systemProgram = '11111111111111111111111111111111';

function transaction(instructions: SolanaInstruction[]): SolanaTransaction {
  return {
    slot: 101,
    meta: { err: null },
    transaction: { signatures: ['signature'], message: { instructions } },
  };
}

function transfer(lamports = 1_000_000_000, destination = recipient): SolanaInstruction {
  return {
    program: 'system',
    programId: systemProgram,
    parsed: {
      type: 'transfer',
      info: { source: 'sender', destination, lamports },
    },
  };
}

describe('payment conversion and parsing', () => {
  it('uses 1,000 credits per SOL with integer lamports', () => {
    expect(lamportsForCredits(1000)).toBe(1_000_000_000);
    expect(lamportsForCredits(1)).toBe(1_000_000);
    expect(creditsForLamports(1_000_000_000)).toBe(1000);
    expect(creditsForLamports(1_500_000)).toBe(1);
    expect(creditsForLamports(999_999)).toBe(0);
    expect(formatSolAmount(1_000_000)).toBe('0.001');
  });

  it('reads a native transfer and parsed memo', () => {
    const result = parseSolanaPayment(transaction([
      transfer(),
      {
        program: 'spl-memo',
        programId: 'Memo1Ujk',
        parsed: { type: 'memo', message: 'client-key' },
      },
    ] as never), recipient);
    expect(result).toMatchObject({ lamports: 1_000_000_000, memo: 'client-key', memoPresent: true });
  });

  it('decodes a raw base58 memo instruction', () => {
    // Base58 for "client-key" is generated here to keep the fixture readable.
    const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let value = 0n;
    for (const byte of Buffer.from('client-key')) value = value * 256n + BigInt(byte);
    let encoded = '';
    while (value > 0n) {
      encoded = alphabet[Number(value % 58n)] + encoded;
      value /= 58n;
    }
    const result = parseSolanaPayment(transaction([
      transfer(),
      { programId: 'Memo1Ujk', data: encoded },
    ] as never), recipient);
    expect(result?.memo).toBe('client-key');
  });

  it('rejects failed, wrong-recipient, and self transfers', () => {
    expect(parseSolanaPayment({ ...transaction([transfer()]), meta: { err: 'failed' } }, recipient)).toBeNull();
    expect(parseSolanaPayment(transaction([transfer(1_000_000_000, 'other')]), recipient)?.lamports).toBe(0);
    expect(parseSolanaPayment(transaction([transfer(1_000_000_000, recipient)]), recipient)?.lamports).toBe(1_000_000_000);
    const self = transaction([{
      program: 'system', programId: systemProgram,
      parsed: { type: 'transfer', info: { source: recipient, destination: recipient, lamports: 1000 } },
    }]);
    expect(parseSolanaPayment(self, recipient)?.lamports).toBe(0);
  });
});