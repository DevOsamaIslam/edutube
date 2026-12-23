import { describe, expect, it, vi } from 'vitest';
import { SolanaRpcClient } from './solana-rpc';

describe('SolanaRpcClient', () => {
  it('uses finalized commitments for payment verification', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ result: 123 }),
    })) as unknown as typeof fetch;
    const client = new SolanaRpcClient('https://rpc.example', fetchMock);
    await expect(client.getSlot()).resolves.toBe(123);
    const body = JSON.parse(String(vi.mocked(fetchMock).mock.calls[0][1]?.body));
    expect(body.method).toBe('getSlot');
    expect(body.params[0].commitment).toBe('finalized');
  });

  it('surfaces RPC errors', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ error: { message: 'rate limited' } }),
    })) as unknown as typeof fetch;
    const client = new SolanaRpcClient('https://rpc.example', fetchMock);
    await expect(client.getSlot()).rejects.toThrow('rate limited');
  });
});