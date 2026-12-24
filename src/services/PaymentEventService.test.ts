import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectPaymentEvents, parsePaymentEvent, type PaymentEvent } from './PaymentEventService';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PaymentEventService', () => {
  it('parses detected and completed events', () => {
    expect(parsePaymentEvent(JSON.stringify({
      type: 'detected', signature: 'sig', lamports: 1_000_000, credits: 1,
    }))).toMatchObject({ type: 'detected', credits: 1 });
    expect(parsePaymentEvent(JSON.stringify({
      type: 'completed', signature: 'sig', lamports: 1_000_000,
      creditsAdded: 1, totalCredits: 42,
    }))).toMatchObject({ type: 'completed', creditsAdded: 1, totalCredits: 42 });
    expect(parsePaymentEvent('not json')).toBeNull();
  });

  it('reads events from an SSE stream', async () => {
    const event: PaymentEvent = {
      type: 'completed', signature: 'sig', lamports: 1_000_000,
      creditsAdded: 1, totalCredits: 42,
    };
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        controller.close();
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, body }) as Response));
    const events: PaymentEvent[] = [];
    const close = connectPaymentEvents('api-key', (next) => events.push(next));

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]).toEqual(event);
    close();
  });
});
