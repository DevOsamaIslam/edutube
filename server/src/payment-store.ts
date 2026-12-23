import { ObjectId, type Collection, type Db, type WithId } from 'mongodb';

export type PaymentSessionStatus = 'open' | 'paid' | 'expired' | 'cancelled';

export interface PaymentSessionDocument {
  apiKey: string;
  memoToken: string;
  recipient: string;
  credits: number;
  lamports: number;
  sinceSlot: number;
  status: PaymentSessionStatus;
  createdAt: Date;
  expiresAt: Date;
  paidAt?: Date;
  cancelledAt?: Date;
  signature?: string;
}

export type PaymentSessionRecord = WithId<PaymentSessionDocument>;

export interface PaymentRecordDocument {
  signature: string;
  apiKey: string;
  recipient: string;
  sessionId?: ObjectId;
  credits: number;
  lamports: number;
  slot: number;
  status: 'pending' | 'completed';
  createdAt: Date;
  updatedAt: Date;
  completedAt?: Date;
}

export type PaymentRecord = WithId<PaymentRecordDocument>;

export interface ListenerStateDocument {
  _id: string;
  lastSlot: number;
  updatedAt: Date;
}

export class PaymentStore {
  private readonly sessions: Collection<PaymentSessionDocument>;
  private readonly payments: Collection<PaymentRecordDocument>;
  private readonly listenerState: Collection<ListenerStateDocument>;

  constructor(db: Db) {
    this.sessions = db.collection<PaymentSessionDocument>('payment_sessions');
    this.payments = db.collection<PaymentRecordDocument>('payments');
    this.listenerState = db.collection<ListenerStateDocument>('payment_listener_state');
  }

  async initialize(): Promise<void> {
    await Promise.all([
      this.sessions.createIndex({ memoToken: 1 }, { unique: true }),
      this.sessions.createIndex({ apiKey: 1, status: 1 }),
      this.sessions.createIndex({ status: 1, expiresAt: 1 }),
      this.payments.createIndex({ signature: 1 }, { unique: true }),
      this.payments.createIndex(
        { sessionId: 1 },
        { unique: true, partialFilterExpression: { sessionId: { $exists: true } } },
      ),
    ]);
  }

  async createSession(
    input: Omit<PaymentSessionDocument, 'status' | 'createdAt'>,
  ): Promise<PaymentSessionRecord> {
    const document: PaymentSessionDocument = {
      ...input,
      status: 'open',
      createdAt: new Date(),
    };
    const result = await this.sessions.insertOne(document);
    return { ...document, _id: result.insertedId };
  }

  async cancelOpenSessionsForApiKey(apiKey: string): Promise<void> {
    await this.sessions.updateMany(
      { apiKey, status: 'open' },
      { $set: { status: 'cancelled', cancelledAt: new Date() } },
    );
  }

  async listOpenSessions(now = new Date()): Promise<PaymentSessionRecord[]> {
    await this.sessions.updateMany(
      { status: 'open', expiresAt: { $lte: now } },
      { $set: { status: 'expired' } },
    );
    return this.sessions.find({ status: 'open', expiresAt: { $gt: now } }).toArray();
  }

  /** Include expired/cancelled sessions so already-sent payments can be recovered. */
  async listAttributionSessions(): Promise<PaymentSessionRecord[]> {
    return this.sessions.find({ status: { $in: ['open', 'expired', 'cancelled'] } }).toArray();
  }

  async cancelSession(id: ObjectId, apiKey: string): Promise<boolean> {
    const result = await this.sessions.updateOne(
      { _id: id, apiKey, status: 'open' },
      { $set: { status: 'cancelled', cancelledAt: new Date() } },
    );
    return result.modifiedCount === 1;
  }

  async completeSession(id: ObjectId, signature: string): Promise<void> {
    await this.sessions.updateOne(
      { _id: id, status: { $in: ['open', 'expired'] } },
      { $set: { status: 'paid', signature, paidAt: new Date() } },
    );
  }

  async claimPayment(
    input: Omit<PaymentRecordDocument, 'status' | 'createdAt' | 'updatedAt'>,
  ): Promise<{ record: PaymentRecord; inserted: boolean; sessionConflict?: boolean }> {
    const now = new Date();
    const document: PaymentRecordDocument = {
      ...input,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    try {
      const result = await this.payments.insertOne(document);
      return { record: { ...document, _id: result.insertedId }, inserted: true };
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      const record = await this.payments.findOne({ signature: input.signature });
      if (record) return { record, inserted: false };
      if (input.sessionId) {
        const sessionPayment = await this.payments.findOne({ sessionId: input.sessionId });
        if (sessionPayment) return { record: sessionPayment, inserted: false, sessionConflict: true };
      }
      throw error;
    }
  }

  async markPaymentCompleted(signature: string): Promise<void> {
    await this.payments.updateOne(
      { signature },
      { $set: { status: 'completed', completedAt: new Date(), updatedAt: new Date() } },
    );
  }

  async findPayment(signature: string): Promise<PaymentRecord | null> {
    return this.payments.findOne({ signature });
  }

  async getOrInitializeListenerCursor(currentSlot: number): Promise<number> {
    const existing = await this.listenerState.findOne({ _id: 'solana' });
    if (existing) return existing.lastSlot;
    // A finalized slot is immutable. Start after the current finalized slot so
    // deploying the listener never credits historical payments.
    const initialSlot = currentSlot + 1;
    try {
      await this.listenerState.insertOne({
        _id: 'solana',
        lastSlot: initialSlot,
        updatedAt: new Date(),
      });
      return initialSlot;
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      const concurrent = await this.listenerState.findOne({ _id: 'solana' });
      if (!concurrent) throw error;
      return concurrent.lastSlot;
    }
  }

  async advanceListenerCursor(slot: number): Promise<void> {
    await this.listenerState.updateOne(
      { _id: 'solana', lastSlot: { $lt: slot } },
      { $set: { lastSlot: slot, updatedAt: new Date() } },
    );
  }
}
