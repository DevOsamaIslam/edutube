import { z } from 'zod';
import { BACKEND_URL } from './backend-config';

const PaymentEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('detected'),
    signature: z.string().min(1).max(512),
    sessionId: z.string().min(1).optional(),
    lamports: z.number().int().positive(),
    credits: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('completed'),
    signature: z.string().min(1).max(512),
    sessionId: z.string().min(1).optional(),
    lamports: z.number().int().positive(),
    creditsAdded: z.number().int().positive(),
    totalCredits: z.number().int().nonnegative(),
  }),
]);

export type PaymentEvent = z.infer<typeof PaymentEventSchema>;

export function parsePaymentEvent(data: string): PaymentEvent | null {
  try {
    const parsed = PaymentEventSchema.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Connect to the backend's authenticated SSE payment stream. The returned
 * function closes the stream and prevents automatic reconnection.
 */
export function connectPaymentEvents(
  apiKey: string,
  onEvent: (event: PaymentEvent) => void,
  onError?: (error: Error) => void,
): () => void {
  const controller = new AbortController();
  let active = true;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

  const connect = async (): Promise<void> => {
    try {
      const response = await fetch(`${BACKEND_URL}/api/payments/sol/events`, {
        headers: { Accept: 'text/event-stream', 'x-api-key': apiKey },
        credentials: 'include',
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Payment event stream failed (${response.status})`);
      if (!response.body) throw new Error('Payment event stream has no body');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const consume = (block: string): void => {
        const data = block.split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .join('\n');
        if (!data) return;
        const event = parsePaymentEvent(data);
        if (event) onEvent(event);
      };

      while (active) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';
        blocks.forEach(consume);
      }
      if (active) throw new Error('Payment event stream closed');
    } catch (cause) {
      if (!active || controller.signal.aborted) return;
      const error = cause instanceof Error ? cause : new Error(String(cause));
      onError?.(error);
      reconnectTimer = setTimeout(() => { void connect(); }, 5_000);
    }
  };

  void connect();
  return () => {
    active = false;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    controller.abort();
  };
}
