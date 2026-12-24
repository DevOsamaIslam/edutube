import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { CreditsPanel } from './CreditsPanel';
import {
  fetchCreditBalance,
  fetchSolPaymentConfig,
  listSolPaymentSessions,
} from '../services/PaymentService';
import { connectPaymentEvents, type PaymentEvent } from '../services/PaymentEventService';

vi.mock('../services/PaymentService', () => ({
  fetchSolPaymentConfig: vi.fn(),
  fetchCreditBalance: vi.fn(),
  listSolPaymentSessions: vi.fn(),
  createSolPaymentSession: vi.fn(),
  cancelSolPaymentSession: vi.fn(),
}));
vi.mock('../services/PaymentEventService', () => ({ connectPaymentEvents: vi.fn() }));
vi.mock('../services/PaymentQrService', () => ({ createPaymentQrDataUrl: vi.fn() }));

let eventHandler: ((event: PaymentEvent) => void) | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  eventHandler = undefined;
  vi.mocked(fetchSolPaymentConfig).mockResolvedValue({ recipient: 'recipient', creditsPerSol: 1000 });
  vi.mocked(fetchCreditBalance).mockResolvedValue(10);
  vi.mocked(listSolPaymentSessions).mockResolvedValue([]);
  vi.mocked(connectPaymentEvents).mockImplementation((_apiKey, onEvent) => {
    eventHandler = onEvent;
    return vi.fn();
  });
});

afterEach(() => {
  cleanup();
});

describe('CreditsPanel payment events', () => {
  it('shows found and confirmed messages and updates the total credits', async () => {
    render(<CreditsPanel apiKey="api-key" />);
    await screen.findByText('Balance: 10 credits');
    expect(screen.getByRole('button', { name: 'Create payment' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start listening' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refresh' })).not.toBeInTheDocument();
    expect(eventHandler).toBeDefined();

    act(() => eventHandler?.({
      type: 'detected', signature: 'sig', lamports: 1_000_000, credits: 1,
    }));
    await screen.findByText('Transaction found. Waiting for blockchain confirmation…');

    act(() => eventHandler?.({
      type: 'completed', signature: 'sig', lamports: 1_000_000,
      creditsAdded: 1, totalCredits: 11,
    }));
    await screen.findByText('Payment confirmed. 1 credit added. Total credits: 11.');
    expect(screen.getByText('Balance: 11 credits')).toBeInTheDocument();
  });
});
