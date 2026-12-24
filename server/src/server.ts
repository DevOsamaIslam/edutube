import 'dotenv/config';
import express, { type Request, type RequestHandler, type Response } from 'express';
import {
  connectUserStore,
  PERSISTENT_COOKIE_MAX_AGE_SECONDS,
  PERSISTENT_COOKIE_NAME,
  UserStore,
  type UserRecord,
} from './db';
import { InvalidApiKeyError, QuotaExceededError } from './errors';
import { OpenRouterError, requestOpenRouter } from './openrouter';
import { generateQuiz } from './quiz';
import { nextUtcMidnight, quotaView } from './quota';
import { PaymentStore } from './payment-store';
import {
  CREDITS_PER_SOL,
  DEFAULT_SOL_PAYMENT_ADDRESS,
  DEFAULT_SOLANA_RPC_URL,
  SolanaPaymentService,
  isPaymentServiceError,
  paymentSessionView,
} from './payment-service';

interface AppConfig {
  openRouterKey: string;
  model: string;
  payments?: SolanaPaymentService;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCookies(header = ''): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    try {
      cookies[name] = decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      cookies[name] = part.slice(separator + 1).trim();
    }
  }
  return cookies;
}

function setPersistentCookie(req: Request, res: Response, token: string): void {
  const secure = req.secure || req.get('x-forwarded-proto') === 'https';
  const sameSite = secure ? 'None' : 'Lax';
  res.append('Set-Cookie',
    `${PERSISTENT_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; ` +
    `Max-Age=${PERSISTENT_COOKIE_MAX_AGE_SECONDS}; HttpOnly; SameSite=${sameSite}${secure ? '; Secure' : ''}`);
}

function registrationResponse(user: UserRecord) {
  return {
    ok: true,
    apiKey: user.apiKey,
    persistentToken: user.persistentToken,
    quota: quotaView(user),
  };
}

function validateChat(body: unknown): {
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  maxTokens: number;
  temperature?: number;
} {
  if (!isObject(body) || !Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 20) {
    throw new Error('messages must contain 1 to 20 items');
  }
  for (const message of body.messages) {
    if (!isObject(message) || !['system', 'user', 'assistant'].includes(message.role as string) ||
        typeof message.content !== 'string' || !message.content || message.content.length > 16_000) {
      throw new Error('Invalid message');
    }
  }
  const maxTokens = body.max_tokens === undefined ? 512 : body.max_tokens;
  if (!Number.isInteger(maxTokens) || (maxTokens as number) < 1 || (maxTokens as number) > 4096) {
    throw new Error('max_tokens must be an integer from 1 to 4096');
  }
  const temperature = body.temperature as number | undefined;
  if (temperature !== undefined && (typeof temperature !== 'number' || !Number.isFinite(temperature) ||
      temperature < 0 || temperature > 2)) {
    throw new Error('temperature must be between 0 and 2');
  }
  return {
    messages: body.messages as Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    maxTokens: maxTokens as number,
    temperature,
  };
}

export function createApp(store: UserStore, config: AppConfig) {
  const app = express();
  const buckets = new Map<string, { startedAt: number; count: number }>();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb' }));
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    if (origin) {
      res.set({
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Headers': 'Content-Type, x-api-key',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        Vary: 'Origin',
      });
    } else {
      res.set('Access-Control-Allow-Origin', '*');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  const rateLimit: RequestHandler = (req, res, next) => {
    const now = Date.now();
    const key = req.socket.remoteAddress || 'unknown';
    let bucket = buckets.get(key);
    if (!bucket || now - bucket.startedAt >= 60_000) {
      bucket = { startedAt: now, count: 0 };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > 20) {
      res.set('Retry-After', '60');
      return res.status(429).json({ error: 'Too many requests' });
    }
    next();
  };

  const requireUser: RequestHandler = async (req, res, next) => {
    const apiKey = req.get('x-api-key') || '';
    if (!apiKey || apiKey.length > 512) return res.status(401).json({ error: 'Invalid or missing x-api-key' });
    try {
      res.locals.user = await store.findByApiKey(apiKey);
      next();
    } catch (error) {
      if (error instanceof InvalidApiKeyError) return res.status(401).json({ error: 'Invalid or missing x-api-key' });
      next(error);
    }
  };

  app.get('/health', (_req, res) => res.json({ status: 'ok', database: 'mongodb' }));

  app.post('/api/register', async (req, res, next) => {
    try {
      if (!isObject(req.body)) return res.status(400).json({ error: 'JSON object body required' });
      const apiKey = req.body.apiKey;
      const bodyToken = req.body.persistentToken;
      if (apiKey !== undefined && (typeof apiKey !== 'string' || apiKey.length > 512)) {
        return res.status(400).json({ error: 'Invalid API key' });
      }
      if (bodyToken !== undefined && (typeof bodyToken !== 'string' || bodyToken.length > 256)) {
        return res.status(400).json({ error: 'Invalid persistent token' });
      }
      const cookieToken = parseCookies(req.get('cookie'))[PERSISTENT_COOKIE_NAME];
      const user = await store.register({
        apiKey: typeof apiKey === 'string' && apiKey ? apiKey : undefined,
        persistentToken: typeof bodyToken === 'string' && bodyToken ? bodyToken : cookieToken,
      });
      setPersistentCookie(req, res, user.persistentToken);
      res.json(registrationResponse(user));
    } catch (error) {
      if (error instanceof InvalidApiKeyError) return res.status(401).json({ error: error.message });
      next(error);
    }
  });

  app.get('/api/quota', requireUser, (_req, res) => {
    res.json({ ok: true, quota: quotaView(res.locals.user as UserRecord) });
  });

  app.get('/api/credits', requireUser, (_req, res) => {
    const user = res.locals.user as UserRecord;
    res.json({ ok: true, credits: Math.max(0, user.credits ?? 0) });
  });

  app.get('/api/payments/sol/config', (_req, res) => {
    res.json({
      ok: true,
      recipient: config.payments?.recipient ?? DEFAULT_SOL_PAYMENT_ADDRESS,
      creditsPerSol: CREDITS_PER_SOL,
    });
  });

  app.get('/api/payments/sol/events', requireUser, (req, res) => {
    if (!config.payments) return res.status(503).json({ error: 'Solana payments are not configured' });
    const apiKey = (res.locals.user as UserRecord).apiKey;
    res.status(200).set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.flushHeaders();

    const unsubscribe = config.payments.onEvent((event) => {
      if (event.apiKey !== apiKey) return;
      const payload = {
        type: event.type,
        signature: event.signature,
        sessionId: event.sessionId,
        lamports: event.lamports,
        ...(event.type === 'detected'
          ? { credits: event.credits }
          : { creditsAdded: event.creditsAdded, totalCredits: event.totalCredits }),
      };
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    });
    const heartbeat = setInterval(() => res.write(': keepalive\n\n'), 15_000);
    heartbeat.unref();
    res.write(': connected\n\n');
    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  app.post('/api/payments/sol/sessions', requireUser, async (req, res, next) => {
    if (!config.payments) return res.status(503).json({ error: 'SOL payments are not configured' });
    if (req.body !== undefined && !isObject(req.body)) {
      return res.status(400).json({ error: 'JSON object body required' });
    }
    const credits = isObject(req.body) ? req.body.credits : undefined;
    if (credits !== undefined && (!Number.isInteger(credits) ||
        (credits as number) < 1 || (credits as number) > 1_000_000)) {
      return res.status(400).json({ error: 'Credits must be an integer from 1 to 1000000' });
    }
    try {
      const session = await config.payments.createSession(
        (res.locals.user as UserRecord).apiKey,
        credits as number | undefined,
      );
      res.status(201).json({ ok: true, session: paymentSessionView(session) });
    } catch (error) {
      if (isPaymentServiceError(error)) return res.status(502).json({ error: 'Solana RPC is unavailable' });
      next(error);
    }
  });

  app.get('/api/payments/sol/sessions', requireUser, async (_req, res, next) => {
    if (!config.payments) return res.status(503).json({ error: 'SOL payments are not configured' });
    try {
      const sessions = await config.payments.listSessions((res.locals.user as UserRecord).apiKey);
      res.json({ ok: true, sessions: sessions.map(paymentSessionView) });
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/payments/sol/sessions/:id', requireUser, async (req, res, next) => {
    if (!config.payments) return res.status(503).json({ error: 'SOL payments are not configured' });
    try {
      const cancelled = await config.payments.cancelSession(
        (res.locals.user as UserRecord).apiKey,
        typeof req.params.id === 'string' ? req.params.id : '',
      );
      if (!cancelled) return res.status(404).json({ error: 'Open payment session not found' });
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/chat', rateLimit, requireUser, async (req, res, next) => {
    try {
      const { messages, maxTokens, temperature } = validateChat(req.body);
      const content = await requestOpenRouter({
        apiKey: config.openRouterKey,
        model: config.model,
        messages,
        maxTokens,
        temperature,
      });
      res.json({ choices: [{ message: { role: 'assistant', content } }] });
    } catch (error) {
      if (error instanceof OpenRouterError) return res.status(error.status).json({ error: error.message });
      if (error instanceof Error && /messages|Invalid message|max_tokens|temperature/.test(error.message)) {
        return res.status(400).json({ error: error.message });
      }
      next(error);
    }
  });


  app.post('/api/quiz', rateLimit, requireUser, async (req, res, next) => {
    let reserved: UserRecord | undefined;
    let reservationSource: 'credit' | 'quota' = 'quota';
    try {
      const { transcript, numberOfQuestions, language, schema } = req.body || {};
      if (typeof transcript !== 'string' || !transcript.trim() || transcript.length > 60_000 ||
          !Number.isInteger(numberOfQuestions) || numberOfQuestions < 1 || numberOfQuestions > 10 ||
          typeof language !== 'string' || !language.trim() || language.length > 30 ||
          (schema !== undefined && (!isObject(schema) || JSON.stringify(schema).length > 16_000))) {
        return res.status(400).json({ error: 'Invalid quiz request' });
      }
      const reservation = await store.consumeQuizWithSource((res.locals.user as UserRecord).apiKey);
      reserved = reservation.user;
      reservationSource = reservation.source;
      const result = await generateQuiz({
        apiKey: config.openRouterKey,
        model: config.model,
        transcript,
        numberOfQuestions,
        language,
        schema: isObject(schema) ? schema : undefined,
      });
      res.json({ ...result, quota: quotaView(reserved) });
    } catch (error) {
      if (reserved) {
        await store.refundQuiz(reserved._id, reserved.quotaDay, reservationSource).catch(() => undefined);
      }
      if (error instanceof QuotaExceededError) {
        return res.status(429).json({ error: error.message, quota: error.quota });
      }
      if (error instanceof OpenRouterError) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  });

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((error: Error & { type?: string }, _req: Request, res: Response, _next: express.NextFunction) => {
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large' });
    console.error('Request error:', error.message);
    return res.status(500).json({ error: 'Internal server error' });
  });
  return app;
}

function scheduleDailyQuotaReset(store: UserStore): void {
  const run = async (): Promise<void> => {
    try {
      await store.resetExpiredQuotas();
    } catch (error) {
      console.error('Could not reset daily quotas:', error instanceof Error ? error.message : error);
    }
    const delay = Math.max(1_000, nextUtcMidnight().getTime() - Date.now());
    const timer = setTimeout(() => void run(), delay);
    timer.unref();
  };
  void run();
}

function positiveEnvNumber(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

async function main(): Promise<void> {
  const openRouterKey = process.env.API_KEY;
  const mongoUri = process.env.MONGODB_URI;
  if (!openRouterKey) throw new Error('API_KEY is required');
  if (!mongoUri) throw new Error('MONGODB_URI is required');
  const model = process.env.OPENROUTER_MODEL || 'liquid/lfm-3-1.7b:free';
  const database = process.env.MONGODB_DB || 'edutube';
  const { store, client } = await connectUserStore(mongoUri, database);
  const paymentStore = new PaymentStore(client.db(database));
  await paymentStore.initialize();
  const payments = new SolanaPaymentService(store, paymentStore, {
    recipient: process.env.SOL_PAYMENT_ADDRESS || DEFAULT_SOL_PAYMENT_ADDRESS,
    rpcUrl: process.env.SOLANA_RPC_URL || DEFAULT_SOLANA_RPC_URL,
    pollIntervalMs: positiveEnvNumber(process.env.SOL_PAYMENT_POLL_INTERVAL_MS, 15_000),
    sessionDurationMs: positiveEnvNumber(
      process.env.SOL_PAYMENT_SESSION_MINUTES,
      15,
    ) * 60_000,
  });
  scheduleDailyQuotaReset(store);
  const app = createApp(store, { openRouterKey, model, payments });
  payments.start();
  const port = Number.parseInt(process.env.PORT || '3000', 10);
  const host = process.env.HOST || '0.0.0.0';
  const server = app.listen(port, host, () => console.log(`API listening on ${host}:${port}`));
  server.on('error', (error) => {
    console.error('Server error:', error.message);
    payments.stop();
    void client.close().finally(() => process.exit(1));
  });
  const shutdown = () => {
    payments.stop();
    server.close(() => void client.close().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 5_000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) {
  void main().catch((error) => {
    console.error('Could not start API:', error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
