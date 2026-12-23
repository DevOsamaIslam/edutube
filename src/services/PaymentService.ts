import { z } from 'zod';
import { BACKEND_URL } from './backend-config';

export interface SolPaymentConfig {
  recipient: string;
  creditsPerSol: number;
}

export interface SolPaymentSession {
  id: string;
  recipient: string;
  amountSol: string;
  lamports: number;
  credits: number;
  memo: string;
  expiresAt: string;
  paymentUri: string;
}

const ConfigSchema = z.object({
  ok: z.literal(true),
  recipient: z.string().min(1),
  creditsPerSol: z.number().int().positive(),
});

const SessionSchema = z.object({
  id: z.string().min(1),
  recipient: z.string().min(1),
  amountSol: z.string().min(1),
  lamports: z.number().int().nonnegative(),
  credits: z.number().int().nonnegative(),
  memo: z.string().min(1),
  expiresAt: z.string(),
  paymentUri: z.string().startsWith('solana:'),
});

const SessionsSchema = z.object({
  ok: z.literal(true),
  sessions: z.array(SessionSchema),
});

async function responseJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

function errorMessage(data: unknown, fallback: string): string {
  if (typeof data === 'object' && data !== null && 'error' in data &&
      typeof data.error === 'string') return data.error;
  return fallback;
}

export async function fetchSolPaymentConfig(): Promise<SolPaymentConfig> {
  const response = await fetch(`${BACKEND_URL}/api/payments/sol/config`);
  const data = await responseJson(response);
  const parsed = ConfigSchema.safeParse(data);
  if (!response.ok || !parsed.success) {
    throw new Error(errorMessage(data, 'Could not load SOL payment configuration'));
  }
  return { recipient: parsed.data.recipient, creditsPerSol: parsed.data.creditsPerSol };
}

export async function fetchCreditBalance(apiKey: string): Promise<number> {
  const response = await fetch(`${BACKEND_URL}/api/credits`, {
    headers: { 'x-api-key': apiKey },
  });
  const data = await responseJson(response);
  const parsed = z.object({ ok: z.literal(true), credits: z.number().int().nonnegative() })
    .safeParse(data);
  if (!response.ok || !parsed.success) {
    throw new Error(errorMessage(data, 'Could not load your credit balance'));
  }
  return parsed.data.credits;
}

export async function createSolPaymentSession(
  apiKey: string,
  credits?: number,
): Promise<SolPaymentSession> {
  const response = await fetch(`${BACKEND_URL}/api/payments/sol/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
    body: JSON.stringify(credits === undefined ? {} : { credits }),
  });
  const data = await responseJson(response);
  const parsed = z.object({ ok: z.literal(true), session: SessionSchema }).safeParse(data);
  if (!response.ok || !parsed.success) {
    throw new Error(errorMessage(data, 'Could not create the SOL payment session'));
  }
  return parsed.data.session;
}

export async function listSolPaymentSessions(apiKey: string): Promise<SolPaymentSession[]> {
  const response = await fetch(`${BACKEND_URL}/api/payments/sol/sessions`, {
    headers: { 'x-api-key': apiKey },
  });
  const data = await responseJson(response);
  const parsed = SessionsSchema.safeParse(data);
  if (!response.ok || !parsed.success) {
    throw new Error(errorMessage(data, 'Could not load SOL payment sessions'));
  }
  return parsed.data.sessions;
}

export async function cancelSolPaymentSession(apiKey: string, id: string): Promise<void> {
  const response = await fetch(`${BACKEND_URL}/api/payments/sol/sessions/${id}`, {
    method: 'DELETE',
    headers: { 'x-api-key': apiKey },
  });
  const data = await responseJson(response);
  if (!response.ok) throw new Error(errorMessage(data, 'Could not cancel the payment session'));
}
