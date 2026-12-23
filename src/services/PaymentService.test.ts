import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cancelSolPaymentSession,
  createSolPaymentSession,
  fetchCreditBalance,
  fetchSolPaymentConfig,
  listSolPaymentSessions,
} from './PaymentService';
import { BACKEND_URL } from './backend-config';

const fetchMock = vi.fn();
const session = {
  id: 'session-1',
  recipient: 'recipient',
  amountSol: '1',
  lamports: 1_000_000_000,
  credits: 1000,
  memo: 'memo-1',
  expiresAt: '2026-01-01T00:15:00.000Z',
  paymentUri: 'solana:recipient?amount=1&memo=memo-1',
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

describe('PaymentService', () => {
  it('loads and validates the public SOL configuration', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, recipient: 'recipient', creditsPerSol: 1000 }));
    await expect(fetchSolPaymentConfig()).resolves.toEqual({ recipient: 'recipient', creditsPerSol: 1000 });
    expect(fetchMock).toHaveBeenCalledWith(`${BACKEND_URL}/api/payments/sol/config`);
  });

  it('reads the authenticated credit balance', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, credits: 42 }));
    await expect(fetchCreditBalance('api-key')).resolves.toBe(42);
    expect(fetchMock).toHaveBeenCalledWith(`${BACKEND_URL}/api/credits`, {
      headers: { 'x-api-key': 'api-key' },
    });
  });

  it('creates a purchase session with an integer credit amount', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, session }, true));
    await expect(createSolPaymentSession('api-key', 1000)).resolves.toEqual(session);
    expect(fetchMock).toHaveBeenCalledWith(`${BACKEND_URL}/api/payments/sol/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'api-key' },
      body: JSON.stringify({ credits: 1000 }),
    });
  });

  it('creates a listen-only session without an amount', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, session: { ...session, amountSol: '0', lamports: 0, credits: 0 } }));
    await expect(createSolPaymentSession('api-key')).resolves.toMatchObject({ lamports: 0, credits: 0 });
    expect(fetchMock.mock.calls[0][1].body).toBe('{}');
  });

  it('lists and cancels sessions', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, sessions: [session] }));
    await expect(listSolPaymentSessions('api-key')).resolves.toEqual([session]);
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));
    await expect(cancelSolPaymentSession('api-key', 'session-1')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenLastCalledWith(`${BACKEND_URL}/api/payments/sol/sessions/session-1`, {
      method: 'DELETE',
      headers: { 'x-api-key': 'api-key' },
    });
  });

  it('surfaces backend errors', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'Invalid payment request' }, false));
    await expect(createSolPaymentSession('api-key', 1000)).rejects.toThrow('Invalid payment request');
  });
});