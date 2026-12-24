import { randomBytes } from 'node:crypto';
import { ObjectId } from 'mongodb';
import type { UserStore } from './db';
import {
  CREDITS_PER_SOL,
  creditsForLamports,
  eligiblePaymentSessions,
  formatSolAmount,
  lamportsForCredits,
  parseSolanaPayment,
  type ParsedSolanaPayment,
  type SolanaTransaction,
} from './payments';
import type { PaymentRecord, PaymentSessionRecord, PaymentStore } from './payment-store';
import { SolanaRpcClient, SolanaRpcError, type SignatureInfo } from './solana-rpc';

export const DEFAULT_SOL_PAYMENT_ADDRESS = '3ve9ypAnmiFvFk41PPfkHZxWH2dpDGmrFEZXHnJ8VQuh';
export const DEFAULT_SOLANA_RPC_URL = 'https://api.mainnet-beta.solana.com';

export interface PaymentServiceConfig {
  recipient: string;
  rpcUrl: string;
  pollIntervalMs?: number;
  sessionDurationMs?: number;
}

export interface PaymentSessionView {
  id: string;
  recipient: string;
  amountSol: string;
  lamports: number;
  credits: number;
  memo: string;
  expiresAt: string;
  paymentUri: string;
}

interface PaymentAttribution {
  apiKey: string;
  sessionId?: ObjectId;
  credits: number;
  lamports: number;
}

export type PaymentEvent =
  | {
      type: 'detected';
      apiKey: string;
      signature: string;
      sessionId?: string;
      lamports: number;
      credits: number;
    }
  | {
      type: 'completed';
      apiKey: string;
      signature: string;
      sessionId?: string;
      lamports: number;
      creditsAdded: number;
      totalCredits: number;
    };

type PaymentEventListener = (event: PaymentEvent) => void;

function sameAttribution(record: PaymentAttribution, expected: PaymentAttribution): boolean {
  const sameSession = expected.sessionId
    ? record.sessionId?.equals(expected.sessionId) === true
    : record.sessionId === undefined;
  return record.apiKey === expected.apiKey && sameSession &&
    record.credits === expected.credits && record.lamports === expected.lamports;
}

export function paymentSessionView(session: PaymentSessionRecord): PaymentSessionView {
  const amountSol = formatSolAmount(session.lamports);
  const params = new URLSearchParams({ memo: session.memoToken });
  if (session.lamports > 0) params.set('amount', amountSol);
  return {
    id: session._id.toString(),
    recipient: session.recipient,
    amountSol,
    lamports: session.lamports,
    credits: session.credits,
    memo: session.memoToken,
    expiresAt: session.expiresAt.toISOString(),
    paymentUri: `solana:${session.recipient}?${params.toString()}`,
  };
}

/** Polls finalized RPC data and awards credits idempotently. */
export class SolanaPaymentService {
  private readonly rpc: SolanaRpcClient;
  private readonly pollIntervalMs: number;
  private readonly sessionDurationMs: number;
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  private operationQueue: Promise<void> = Promise.resolve();
  private readonly eventListeners = new Set<PaymentEventListener>();
  private readonly detectedPayments = new Set<string>();

  constructor(
    private readonly users: UserStore,
    private readonly payments: PaymentStore,
    private readonly config: PaymentServiceConfig,
    rpc?: SolanaRpcClient,
  ) {
    this.rpc = rpc ?? new SolanaRpcClient(config.rpcUrl);
    this.pollIntervalMs = config.pollIntervalMs ?? 15_000;
    this.sessionDurationMs = config.sessionDurationMs ?? 15 * 60_000;
  }

  get recipient(): string {
    return this.config.recipient;
  }

  onEvent(listener: PaymentEventListener): () => void {
    this.eventListeners.add(listener);
    return () => { this.eventListeners.delete(listener); };
  }

  private emit(event: PaymentEvent): void {
    for (const listener of this.eventListeners) {
      try {
        listener(event);
      } catch (error) {
        this.logError(error);
      }
    }
  }

  private emitDetected(record: PaymentRecord): void {
    if (this.detectedPayments.has(record.signature)) return;
    this.detectedPayments.add(record.signature);
    this.emit({
      type: 'detected',
      apiKey: record.apiKey,
      signature: record.signature,
      sessionId: record.sessionId?.toString(),
      lamports: record.lamports,
      credits: record.credits,
    });
  }

  private async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.operationQueue;
    let release = () => {};
    this.operationQueue = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  async createSession(apiKey: string, credits?: number): Promise<PaymentSessionRecord> {
    return this.exclusive(async () => {
      const lamports = credits === undefined ? 0 : lamportsForCredits(credits);
      const sinceSlot = await this.rpc.getSlot();
      await this.payments.cancelOpenSessionsForApiKey(apiKey);
      const now = new Date();
      return this.payments.createSession({
        apiKey,
        memoToken: `edutube_${randomBytes(24).toString('base64url')}`,
        recipient: this.config.recipient,
        credits: credits ?? 0,
        lamports,
        sinceSlot,
        expiresAt: new Date(now.getTime() + this.sessionDurationMs),
      });
    });
  }

  async listSessions(apiKey: string): Promise<PaymentSessionRecord[]> {
    const sessions = await this.payments.listOpenSessions();
    return sessions.filter((session) => session.apiKey === apiKey);
  }

  async cancelSession(apiKey: string, id: string): Promise<boolean> {
    if (!ObjectId.isValid(id)) return false;
    return this.exclusive(() => this.payments.cancelSession(new ObjectId(id), apiKey));
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.initializeAndPoll().catch((error) => this.logError(error)).finally(() => this.schedule());
  }

  private async initializeAndPoll(): Promise<void> {
    await this.exclusive(async () => {
      // Capture the cursor at startup, before the first RPC signatures request.
      // This avoids skipping a payment finalized just after the server starts.
      const slot = await this.rpc.getSlot();
      await this.payments.getOrInitializeListenerCursor(slot);
      await this.pollOnce();
    });
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private schedule(): void {
    if (!this.running) return;
    this.timer = setTimeout(() => {
      void this.poll().catch((error) => this.logError(error)).finally(() => this.schedule());
    }, this.pollIntervalMs);
    this.timer.unref();
  }

  private logError(error: unknown): void {
    console.error('Solana payment listener:', error instanceof Error ? error.message : error);
  }

  async poll(): Promise<void> {
    return this.exclusive(() => this.pollOnce());
  }

  private async pollOnce(): Promise<void> {
    const currentSlot = await this.rpc.getSlot();
    const cursor = await this.payments.getOrInitializeListenerCursor(currentSlot);
    const candidates = await this.signaturesAfter(cursor);
    let maxSlot = cursor;

    for (const info of candidates) {
      maxSlot = Math.max(maxSlot, info.slot);
      if (info.err !== null) continue;
      const transaction = await this.rpc.getTransaction(info.signature);
      if (!transaction) throw new Error(`Transaction ${info.signature} is not available yet`);
      if (transaction.slot !== info.slot) throw new Error('RPC transaction slot mismatch');
      // Refresh sessions for each transaction so a session created while an
      // earlier RPC request was in flight can still attribute its payment.
      const currentSessions = await this.payments.listAttributionSessions();
      await this.processTransaction(
        info.signature,
        transaction,
        currentSessions,
        info.blockTime ?? transaction.blockTime ?? undefined,
      );
    }
    if (currentSlot >= cursor) {
      await this.payments.advanceListenerCursor(Math.max(maxSlot, currentSlot) + 1);
    }
  }

  private async signaturesAfter(cursor: number): Promise<SignatureInfo[]> {
    const signatures: SignatureInfo[] = [];
    let before: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      const batch = await this.rpc.getSignaturesForAddress(this.config.recipient, 100, before);
      signatures.push(...batch);
      const oldest = batch[batch.length - 1];
      if (batch.length < 100 || !oldest || oldest.slot < cursor) break;
      before = oldest.signature;
      if (page === 19) throw new Error('Too many Solana signatures since the payment cursor');
    }
    return signatures
      .filter((info) => info.slot >= cursor)
      .sort((a, b) => a.slot - b.slot || a.signature.localeCompare(b.signature));
  }

  async processTransaction(
    signature: string,
    transaction: SolanaTransaction,
    sessions: PaymentSessionRecord[],
    paymentBlockTime?: number,
  ): Promise<boolean> {
    const payment = parseSolanaPayment(transaction, this.config.recipient);
    if (!payment || payment.lamports <= 0 || !Number.isSafeInteger(transaction.slot)) return false;
    if (transaction.transaction?.signatures &&
        !transaction.transaction.signatures.includes(signature)) return false;

    // Finalize an interrupted payment from its stored attribution, even if its
    // session has since expired or been cancelled.
    const existing = await this.payments.findPayment(signature);
    if (existing) {
      if (existing.status === 'pending') this.emitDetected(existing);
      return this.finalizePayment(existing, payment, transaction.slot);
    }
    if (payment.memoParseFailed) return false;

    const attribution = await this.attributePayment(
      payment,
      transaction.slot,
      sessions,
      paymentBlockTime ?? transaction.blockTime ?? undefined,
    );
    if (!attribution) return false;
    const claimed = await this.payments.claimPayment({
      signature,
      ...attribution,
      recipient: this.config.recipient,
      slot: transaction.slot,
    });
    if (claimed.sessionConflict) return false;
    if (!sameAttribution(claimed.record, attribution)) {
      throw new Error(`Conflicting attribution for payment ${signature}`);
    }
    if (claimed.record.status === 'pending') this.emitDetected(claimed.record);
    return this.finalizePayment(claimed.record, payment, transaction.slot);
  }

  private async attributePayment(
    payment: ParsedSolanaPayment,
    slot: number,
    sessions: PaymentSessionRecord[],
    paymentBlockTime?: number,
  ): Promise<PaymentAttribution | null> {
    const credits = creditsForLamports(payment.lamports);
    if (!credits || !Number.isSafeInteger(credits)) return null;
    const paymentTime = paymentBlockTime === undefined
      ? new Date()
      : new Date(paymentBlockTime * 1000);
    if (!Number.isFinite(paymentTime.getTime())) return null;
    const eligible = eligiblePaymentSessions(payment, slot, sessions, paymentTime);
    let session: PaymentSessionRecord | undefined;

    if (!payment.memoPresent) {
      // Only the listen-only mode supports memo-less payments. Fixed purchase
      // sessions require their one-time memo to avoid ambiguous attribution.
      if (eligible.length !== 1 || eligible[0].lamports !== 0) return null;
      session = eligible[0];
    } else {
      const memo = payment.memo?.trim();
      if (!memo) return null;
      const tokenMatches = eligible.filter((candidate) => candidate.memoToken === memo);
      if (tokenMatches.length !== 1) return null;
      session = tokenMatches[0];
      if (session.lamports > 0 && session.lamports !== payment.lamports) return null;
    }

    return {
      apiKey: session.apiKey,
      sessionId: session._id,
      credits,
      lamports: payment.lamports,
    };
  }

  private async finalizePayment(
    record: PaymentRecord,
    payment: ParsedSolanaPayment,
    slot: number,
  ): Promise<boolean> {
    if (record.recipient !== payment.recipient || record.lamports !== payment.lamports ||
        record.slot !== slot || record.credits !== creditsForLamports(payment.lamports)) {
      throw new Error(`Payment data changed for ${record.signature}`);
    }
    if (record.status === 'completed') {
      this.detectedPayments.delete(record.signature);
      if (record.sessionId) await this.payments.completeSession(record.sessionId, record.signature);
      return false;
    }

    const credited = await this.users.creditForPayment(record.apiKey, record.signature, record.credits);
    await this.payments.markPaymentCompleted(record.signature);
    if (record.sessionId) await this.payments.completeSession(record.sessionId, record.signature);
    this.detectedPayments.delete(record.signature);
    if (credited) {
      const user = await this.users.findByApiKey(record.apiKey);
      this.emit({
        type: 'completed',
        apiKey: record.apiKey,
        signature: record.signature,
        sessionId: record.sessionId?.toString(),
        lamports: record.lamports,
        creditsAdded: record.credits,
        totalCredits: user.credits ?? 0,
      });
    }
    return credited;
  }
}

export function isPaymentServiceError(error: unknown): error is SolanaRpcError {
  return error instanceof SolanaRpcError;
}

export { CREDITS_PER_SOL, type SignatureInfo };
