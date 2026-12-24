import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from './server';
import type { UserStore } from './db';
import type { PaymentEvent, SolanaPaymentService } from './payment-service';

describe('SOL payment event stream', () => {
  it('pushes completed events without exposing the API key', async () => {
    const store = {
      findByApiKey: vi.fn(async (apiKey: string) => ({ apiKey })),
    } as unknown as UserStore;
    let listener: ((event: PaymentEvent) => void) | undefined;
    const payments = {
      recipient: 'recipient',
      onEvent: vi.fn((next: (event: PaymentEvent) => void) => {
        listener = next;
        return vi.fn();
      }),
    } as unknown as SolanaPaymentService;
    const server = createApp(store, {
      openRouterKey: 'test', model: 'test', payments,
    }).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const response = await fetch(`http://127.0.0.1:${port}/api/payments/sol/events`, {
        headers: { 'x-api-key': 'api-key' },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const nextData = async (): Promise<string> => {
        while (true) {
          const { done, value } = await reader.read();
          if (done) throw new Error('Event stream closed');
          buffer += decoder.decode(value, { stream: true });
          const boundary = buffer.indexOf('\n\n');
          if (boundary < 0) continue;
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          if (block.includes('data:')) return block;
        }
      };

      listener?.({
        type: 'completed', apiKey: 'api-key', signature: 'sig', lamports: 1_000_000,
        creditsAdded: 1, totalCredits: 42,
      });
      const event = await nextData();
      expect(event).toContain('"creditsAdded":1');
      expect(event).toContain('"totalCredits":42');
      expect(event).not.toContain('api-key');
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
