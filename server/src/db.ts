import { randomBytes } from 'node:crypto';
import {
  MongoClient,
  type Collection,
  type Db,
  type ObjectId,
  type WithId,
} from 'mongodb';
import { InvalidApiKeyError, QuotaExceededError } from './errors';
import { DAILY_QUOTA, nextUtcMidnight, quotaView, utcDay, type QuotaView } from './quota';

export const PERSISTENT_COOKIE_NAME = 'edutube_user';
export const PERSISTENT_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

export interface UserDocument {
  apiKey: string;
  persistentToken: string;
  quota: number;
  quotaDay: string;
  quotaResetAt: Date;
  /** Optional for backward compatibility with users created before paid credits. */
  credits?: number;
  processedPaymentSignatures?: string[];
  createdAt: Date;
  updatedAt: Date;
}

export type UserRecord = WithId<UserDocument>;

export class UserStore {
  private readonly users: Collection<UserDocument>;

  constructor(db: Db) {
    this.users = db.collection<UserDocument>('users');
  }

  async initialize(): Promise<void> {
    await Promise.all([
      this.users.createIndex({ apiKey: 1 }, { unique: true }),
      this.users.createIndex({ persistentToken: 1 }, { unique: true }),
      this.users.createIndex({ quotaDay: 1 }),
    ]);
  }

  /** Register a new installation, restore a cookie user, or validate an existing key. */
  async register(input: { apiKey?: string; persistentToken?: string }): Promise<UserRecord> {
    if (input.apiKey) {
      const user = await this.users.findOne({ apiKey: input.apiKey });
      if (!user) throw new InvalidApiKeyError();
      // An explicitly supplied valid key is sufficient to re-link this browser,
      // including when an older installation cookie is still present.
      return this.ensureDailyQuota(user);
    }

    if (input.persistentToken) {
      const existing = await this.users.findOne({ persistentToken: input.persistentToken });
      if (existing) return this.ensureDailyQuota(existing);
    }
    return this.createUser();
  }

  private async createUser(): Promise<UserRecord> {
    // A duplicate key is vanishingly unlikely; retry rather than returning a
    // partially registered user if it ever occurs.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const now = new Date();
      const document: UserDocument = {
        apiKey: `edutube_${randomBytes(32).toString('base64url')}`,
        persistentToken: randomBytes(32).toString('base64url'),
        quota: DAILY_QUOTA,
        quotaDay: utcDay(now),
        quotaResetAt: nextUtcMidnight(now),
        credits: 0,
        processedPaymentSignatures: [],
        createdAt: now,
        updatedAt: now,
      };
      try {
        const result = await this.users.insertOne(document);
        return { ...document, _id: result.insertedId };
      } catch (error) {
        if ((error as { code?: number }).code !== 11000 || attempt === 2) throw error;
      }
    }
    throw new Error('Could not create user');
  }

  async findByApiKey(apiKey: string): Promise<UserRecord> {
    const user = await this.users.findOne({ apiKey });
    if (!user) throw new InvalidApiKeyError();
    return this.ensureDailyQuota(user);
  }

  async getQuota(apiKey: string): Promise<QuotaView> {
    return quotaView(await this.findByApiKey(apiKey));
  }

  /** Reset all stale documents at the UTC boundary, even without incoming requests. */
  async resetExpiredQuotas(now = new Date()): Promise<void> {
    const day = utcDay(now);
    await this.users.updateMany(
      { quotaDay: { $ne: day } },
      { $set: { quota: DAILY_QUOTA, quotaDay: day, quotaResetAt: nextUtcMidnight(now), updatedAt: now } },
    );
  }

  private async ensureDailyQuota(user: UserRecord): Promise<UserRecord> {
    const day = utcDay();
    if (user.quotaDay === day) return user;
    const resetAt = nextUtcMidnight();
    const updated = await this.users.findOneAndUpdate(
      { _id: user._id, quotaDay: { $ne: day } },
      { $set: { quota: DAILY_QUOTA, quotaDay: day, quotaResetAt: resetAt, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    return updated ?? this.users.findOne({ _id: user._id }).then((current) => {
      if (!current) throw new InvalidApiKeyError();
      return current;
    });
  }

  /** Atomically record a payment signature and increment the user's balance. */
  async creditForPayment(apiKey: string, signature: string, credits: number): Promise<boolean> {
    if (!Number.isSafeInteger(credits) || credits < 1 || !signature) {
      throw new Error('Invalid payment credit');
    }
    const updated = await this.users.findOneAndUpdate(
      { apiKey, processedPaymentSignatures: { $ne: signature } },
      {
        $inc: { credits },
        $addToSet: { processedPaymentSignatures: signature },
        $set: { updatedAt: new Date() },
      },
      { returnDocument: 'after' },
    );
    if (updated) return true;
    const current = await this.users.findOne({ apiKey });
    if (!current) throw new InvalidApiKeyError();
    if (current.processedPaymentSignatures?.includes(signature)) return false;
    throw new Error('Could not record payment credit');
  }

  /** Atomically reserve one quiz, using paid credits before the daily quota. */
  async consumeQuizWithSource(apiKey: string): Promise<{
    user: UserRecord;
    source: 'credit' | 'quota';
  }> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const user = await this.findByApiKey(apiKey);
      const day = utcDay();
      if ((user.credits ?? 0) > 0) {
        const credited = await this.users.findOneAndUpdate(
          { _id: user._id, credits: { $gt: 0 } },
          { $inc: { credits: -1 }, $set: { updatedAt: new Date() } },
          { returnDocument: 'after' },
        );
        if (credited) return { user: credited, source: 'credit' };
        continue;
      }
      const updated = await this.users.findOneAndUpdate(
        {
          _id: user._id,
          quotaDay: day,
          quota: { $gt: 0 },
          credits: { $not: { $gt: 0 } },
        },
        { $inc: { quota: -1 }, $set: { updatedAt: new Date() } },
        { returnDocument: 'after' },
      );
      if (updated) return { user: updated, source: 'quota' };
      const current = await this.users.findOne({ _id: user._id });
      if (!current) throw new InvalidApiKeyError();
      if (current.quotaDay !== day || (current.credits ?? 0) > 0) continue;
      throw new QuotaExceededError(quotaView(current));
    }
    throw new QuotaExceededError(quotaView({ quota: 0 }));
  }

  /** Backwards-compatible reservation API for callers that only need the user. */
  async consumeQuiz(apiKey: string): Promise<UserRecord> {
    return (await this.consumeQuizWithSource(apiKey)).user;
  }

  async refundQuiz(
    userId: ObjectId,
    day: string,
    source: 'credit' | 'quota' = 'quota',
  ): Promise<void> {
    if (source === 'credit') {
      await this.users.updateOne(
        { _id: userId },
        { $inc: { credits: 1 }, $set: { updatedAt: new Date() } },
      );
      return;
    }
    await this.users.updateOne(
      { _id: userId, quotaDay: day, quota: { $lt: DAILY_QUOTA } },
      { $inc: { quota: 1 }, $set: { updatedAt: new Date() } },
    );
  }
}

export async function connectUserStore(uri: string, database: string): Promise<{
  store: UserStore;
  client: MongoClient;
}> {
  const client = new MongoClient(uri);
  await client.connect();
  const store = new UserStore(client.db(database));
  await store.initialize();
  return { store, client };
}
