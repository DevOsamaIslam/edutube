import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPaymentQrDataUrl } from './PaymentQrService';

const toDataURL = vi.hoisted(() => vi.fn());

vi.mock('qrcode', () => ({
  default: { toDataURL },
}));

beforeEach(() => {
  toDataURL.mockReset();
});

describe('PaymentQrService', () => {
  it('encodes the exact Solana payment URI', async () => {
    const paymentUri = 'solana:recipient?amount=1&memo=one-time-token';
    toDataURL.mockResolvedValue('data:image/png;base64,qr');

    await expect(createPaymentQrDataUrl(paymentUri)).resolves.toBe('data:image/png;base64,qr');
    expect(toDataURL).toHaveBeenCalledWith(paymentUri, expect.objectContaining({
      width: 256,
      errorCorrectionLevel: 'M',
    }));
  });

  it('rejects non-Solana payment URIs', async () => {
    await expect(createPaymentQrDataUrl('https://example.com')).rejects.toThrow('Invalid Solana payment URI');
    expect(toDataURL).not.toHaveBeenCalled();
  });
});
