import { ObjectId } from 'mongodb';
import { describe, expect, it, vi } from 'vitest';
import type { UserStore } from './db';
import { InvalidApiKeyError } from './errors';
import { SolanaPaymentService } from './payment-service';
import type { PaymentRecord, PaymentSessionRecord, PaymentStore } from './payment-store';
import type { SolanaRpcClient } from './solana-rpc';
import type { SolanaTransaction } from './payments';

const recipient = '3ve9ypAnmiFvFk41PPfkHZxWH2dpDGmrFEZXHnJ8VQuh';
const apiKey = 'edutube_test';
const sessionId = new ObjectId();

function session(overrides: Partial<PaymentSessionRecord> = {}): PaymentSessionRecord {
  return {
    _id: sessionId,
    apiKey,
    memoToken: 'one-time-token',
    recipient,
    credits: 1000,
    lamports: 1_000_000_000,
    sinceSlot: 100,
    status: 'open',
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    ...overrides,
  } as PaymentSessionRecord;
}

function paymentTransaction(memo?: string, lamports = 1_000_000_000): SolanaTransaction {
  const instructions = [{
    program: 'system',
    programId: '11111111111111111111111111111111',
    parsed: { type: 'transfer', info: { source: 'sender', destination: recipient, lamports } },
  }];
  if (memo) instructions.push({ programId: 'Memo1Ujk', parsed: { message: memo } } as never);
  return {
    slot: 101,
    meta: { err: null },
    transaction: { signatures: ['signature-1'], message: { instructions } },
  } as SolanaTransaction;
}

function fixture(existing?: PaymentRecord) {
  const users = {
    findByApiKey: vi.fn(async (key: string) => {
      if (key !== apiKey) throw new InvalidApiKeyError();
      return { apiKey, credits: 1000 };
    }),
    creditForPayment: vi.fn(async () => true),
  } as unknown as UserStore;
  const payments = {
    findPayment: vi.fn(async () => existing ?? null),
    claimPayment: vi.fn(async (input: object) => ({
      record: { _id: new ObjectId(), ...input, status: 'pending' }, inserted: true,
    })),
    markPaymentCompleted: vi.fn(async () => undefined),
    completeSession: vi.fn(async () => undefined),
  } as unknown as PaymentStore;
  const service = new SolanaPaymentService(users, payments, {
    recipient,
    rpcUrl: 'https://rpc.example',
  }, {} as SolanaRpcClient);
  return { service, users, payments };
}

describe('SolanaPaymentService attribution', () => {
  it('credits an exact purchase session only with its one-time memo', async () => {
    const { service, users, payments } = fixture();
    await expect(service.processTransaction('signature-1', paymentTransaction('wrong'), [session()])).resolves.toBe(false);
    await expect(service.processTransaction('signature-1', paymentTransaction('one-time-token', 999_999_999), [session()])).resolves.toBe(false);
    await expect(service.processTransaction('signature-1', paymentTransaction('one-time-token'), [session()])).resolves.toBe(true);
    expect(users.creditForPayment).toHaveBeenCalledWith(apiKey, 'signature-1', 1000);
    expect(payments.completeSession).toHaveBeenCalledWith(sessionId, 'signature-1');
  });

  it('supports listen-only sessions with memo-less confirmed amounts', async () => {
    const { service, users } = fixture();
    const listening = session({ lamports: 0, credits: 0 });
    await expect(service.processTransaction('signature-1', paymentTransaction(undefined, 1_500_000), [listening])).resolves.toBe(true);
    expect(users.creditForPayment).toHaveBeenCalledWith(apiKey, 'signature-1', 1);
  });

  it('does not choose between multiple memo-less listeners', async () => {
    const { service, users } = fixture();
    const other = session({ _id: new ObjectId(), apiKey: 'other', memoToken: 'other' });
    await expect(service.processTransaction('signature-1', paymentTransaction(), [session(), other])).resolves.toBe(false);
    expect(users.creditForPayment).not.toHaveBeenCalled();
  });

  it('rejects API keys in public memos and memo-less fixed purchases', async () => {
    const { service, users } = fixture();
    await expect(service.processTransaction('signature-1', paymentTransaction(apiKey, 1_500_000), [])).resolves.toBe(false);
    await expect(service.processTransaction('signature-1', paymentTransaction(), [session()])).resolves.toBe(false);
    expect(users.creditForPayment).not.toHaveBeenCalled();
  });

  it('credits a payment made before expiry even when polled after expiry', async () => {
    const { service, users } = fixture();
    const expired = session({
      status: 'expired',
      expiresAt: new Date('2026-01-01T00:14:00.000Z'),
    });
    const paymentTime = Date.parse('2026-01-01T00:13:30.000Z') / 1000;
    await expect(service.processTransaction(
      'signature-1',
      paymentTransaction('one-time-token'),
      [expired],
      paymentTime,
    )).resolves.toBe(true);
    expect(users.creditForPayment).toHaveBeenCalledWith(apiKey, 'signature-1', 1000);
  });

  it('rejects a session payment made after its expiry', async () => {
    const { service, users } = fixture();
    const expired = session({
      status: 'expired',
      expiresAt: new Date('2026-01-01T00:14:00.000Z'),
    });
    const paymentTime = Date.parse('2026-01-01T00:14:30.000Z') / 1000;
    await expect(service.processTransaction(
      'signature-1',
      paymentTransaction('one-time-token'),
      [expired],
      paymentTime,
    )).resolves.toBe(false);
    expect(users.creditForPayment).not.toHaveBeenCalled();
  });

  it('recovers a pre-cancellation payment but rejects later payments', async () => {
    const { service, users } = fixture();
    const cancelledAt = new Date('2026-01-01T00:15:00.000Z');
    const cancelled = session({ status: 'cancelled', cancelledAt });
    const beforeCancellation = Date.parse('2026-01-01T00:14:30.000Z') / 1000;
    await expect(service.processTransaction(
      'signature-1', paymentTransaction('one-time-token'), [cancelled], beforeCancellation,
    )).resolves.toBe(true);
    const afterCancellation = Date.parse('2026-01-01T00:15:30.000Z') / 1000;
    await expect(service.processTransaction(
      'signature-2', paymentTransaction('one-time-token'), [cancelled], afterCancellation,
    )).resolves.toBe(false);
    expect(users.creditForPayment).toHaveBeenCalledTimes(1);
  });

  it('ignores a second signature for an already claimed session', async () => {
    const { service, users, payments } = fixture();
    const existing = {
      _id: new ObjectId(), signature: 'signature-1', apiKey, recipient, sessionId,
      credits: 1000, lamports: 1_000_000_000, slot: 101, status: 'completed',
    } as PaymentRecord;
    vi.mocked(payments.claimPayment).mockResolvedValue({ record: existing, inserted: false, sessionConflict: true });
    await expect(service.processTransaction('signature-2', paymentTransaction('one-time-token'), [session()])).resolves.toBe(false);
    expect(users.creditForPayment).not.toHaveBeenCalled();
  });

  it('recovers a claimed payment without crediting it twice', async () => {
    const existing = {
      _id: new ObjectId(),
      signature: 'signature-1',
      apiKey,
      recipient,
      sessionId,
      credits: 1000,
      lamports: 1_000_000_000,
      slot: 101,
      status: 'pending',
    } as PaymentRecord;
    const { service, users } = fixture(existing);
    await expect(service.processTransaction('signature-1', paymentTransaction(), [])).resolves.toBe(true);
    expect(users.creditForPayment).toHaveBeenCalledTimes(1);
  });

  it('emits detected and completed events with added and total credits', async () => {
    const { service } = fixture();
    const events: Array<{ type: string; creditsAdded?: number; totalCredits?: number }> = [];
    service.onEvent((event) => events.push(event));

    await expect(service.processTransaction(
      'signature-1', paymentTransaction('one-time-token'), [session()],
    )).resolves.toBe(true);

    expect(events.map((event) => event.type)).toEqual(['detected', 'completed']);
    expect(events[1]).toMatchObject({
      signature: 'signature-1', creditsAdded: 1000, totalCredits: 1000,
    });
  });
});