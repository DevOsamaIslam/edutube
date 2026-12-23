import QRCode from 'qrcode';

/** Generate a QR image for an unsigned Solana Pay transfer request. */
export async function createPaymentQrDataUrl(paymentUri: string): Promise<string> {
  if (!paymentUri.startsWith('solana:')) {
    throw new Error('Invalid Solana payment URI');
  }
  return QRCode.toDataURL(paymentUri, {
    width: 256,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000ff', light: '#ffffffff' },
  });
}
