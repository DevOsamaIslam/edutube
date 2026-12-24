import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, TextField, Typography } from '@mui/material';
import {
  cancelSolPaymentSession,
  createSolPaymentSession,
  fetchCreditBalance,
  fetchSolPaymentConfig,
  listSolPaymentSessions,
  type SolPaymentConfig,
  type SolPaymentSession,
} from '../services/PaymentService';
import { createPaymentQrDataUrl } from '../services/PaymentQrService';
import { connectPaymentEvents } from '../services/PaymentEventService';

interface CreditsPanelProps {
  apiKey: string;
}

function solForCredits(credits: number, creditsPerSol: number): string {
  if (!Number.isInteger(credits) || credits < 1 || creditsPerSol < 1) return '—';
  const lamports = credits * (1_000_000_000 / creditsPerSol);
  if (!Number.isSafeInteger(lamports)) return '—';
  const whole = Math.floor(lamports / 1_000_000_000);
  const fraction = String(lamports % 1_000_000_000).padStart(9, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

export function CreditsPanel({ apiKey }: CreditsPanelProps) {
  const [config, setConfig] = useState<SolPaymentConfig | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [creditsInput, setCreditsInput] = useState('1000');
  const [session, setSession] = useState<SolPaymentSession | null>(null);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [qrError, setQrError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [paymentNotice, setPaymentNotice] = useState<{
    severity: 'info' | 'success';
    text: string;
  } | null>(null);

  const refresh = useCallback(async () => {
    if (!apiKey) {
      setBalance(null);
      setSession(null);
      return;
    }
    try {
      const [nextBalance, sessions] = await Promise.all([
        fetchCreditBalance(apiKey),
        listSolPaymentSessions(apiKey),
      ]);
      setBalance(nextBalance);
      setSession(sessions[0] ?? null);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not refresh credits');
    }
  }, [apiKey]);

  useEffect(() => {
    let active = true;
    setConfig(null);
    setBalance(null);
    setSession(null);
    setError('');
    setPaymentNotice(null);
    void fetchSolPaymentConfig().then((next) => {
      if (active) setConfig(next);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Could not load SOL settings');
    });
    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [refresh]);

  useEffect(() => {
    if (!apiKey) return undefined;
    return connectPaymentEvents(apiKey, (event) => {
      if (event.type === 'detected') {
        setNotice('');
        setPaymentNotice({
          severity: 'info',
          text: 'Transaction found. Waiting for blockchain confirmation…',
        });
        return;
      }
      setBalance(event.totalCredits);
      setSession(null);
      setNotice('');
      setError('');
      setPaymentNotice({
        severity: 'success',
        text: `Payment confirmed. ${event.creditsAdded} ${event.creditsAdded === 1 ? 'credit' : 'credits'} added. Total credits: ${event.totalCredits}.`,
      });
    });
  }, [apiKey]);

  useEffect(() => {
    let active = true;
    setQrCode(null);
    setQrError('');
    if (!session?.paymentUri) return () => { active = false; };
    void createPaymentQrDataUrl(session.paymentUri).then((dataUrl) => {
      if (active) setQrCode(dataUrl);
    }).catch((cause) => {
      if (active) setQrError(cause instanceof Error ? cause.message : 'Could not create the payment QR code');
    });
    return () => { active = false; };
  }, [session?.paymentUri]);

  const credits = Number(creditsInput);
  const validCredits = Number.isInteger(credits) && credits >= 1 && credits <= 1_000_000;
  const create = async () => {
    if (!apiKey || !validCredits || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    setPaymentNotice(null);
    try {
      const next = await createSolPaymentSession(apiKey, credits);
      setSession(next);
      setNotice(`Payment session created for ${next.credits} credits. Send ${next.amountSol} SOL with the memo.`);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create payment session');
    } finally {
      setBusy(false);
    }
  };

  const startListening = async () => {
    if (!apiKey || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    setPaymentNotice(null);
    try {
      const next = await createSolPaymentSession(apiKey);
      setSession(next);
      setNotice('Listening for any SOL amount. Use the memo or leave it empty when exactly one session is active.');
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start payment listener');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!session || busy) return;
    setBusy(true);
    setError('');
    try {
      await cancelSolPaymentSession(apiKey, session.id);
      setSession(null);
      setPaymentNotice(null);
      setNotice('Payment listener cancelled.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not cancel payment session');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box id="credits" sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, borderTop: '1px solid #e5e7eb', pt: 2 }}>
      <Typography variant="subtitle1">SOL credits</Typography>
      <Typography variant="body2" color="text.secondary">
        1 SOL = 1,000 credits. Credits are added after a finalized Solana payment.
      </Typography>
      {config && (
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          Recipient: {config.recipient}
        </Typography>
      )}
      <Typography variant="body2">Balance: {balance === null ? '—' : balance} credits</Typography>
      {!apiKey ? (
        <Alert severity="info">Validate your API key above to buy credits.</Alert>
      ) : (
        <>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <TextField
              size="small"
              type="number"
              label="Credits to buy"
              value={creditsInput}
              onChange={(event) => setCreditsInput(event.target.value)}
              disabled={busy}
              slotProps={{ htmlInput: { min: 1, max: 1_000_000, step: 1 } }}
              sx={{ width: 180 }}
            />
            <Button variant="contained" onClick={() => void create()} disabled={busy || !validCredits}>
              {busy ? 'Working…' : 'Create payment & listen'}
            </Button>
            <Button variant="outlined" onClick={() => void startListening()} disabled={busy}>
              Start listening
            </Button>
            <Button variant="outlined" onClick={() => void refresh()} disabled={busy}>
              Refresh
            </Button>
          </Box>
          <Typography variant="body2" color="text.secondary">
            Amount: {validCredits && config ? `${solForCredits(credits, config.creditsPerSol)} SOL` : '—'}
          </Typography>
        </>
      )}
      {session && (
        <Alert severity="info" sx={{ overflowWrap: 'anywhere' }}>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {session.lamports === 0 ? 'Listening for any SOL amount' : `Listening for ${session.amountSol} SOL`} · expires {new Date(session.expiresAt).toLocaleString()}
          </Typography>
          <Typography variant="body2">Memo: {session.memo}</Typography>
          {qrCode && (
            <Box sx={{ mt: 1, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              <img
                src={qrCode}
                alt={`QR code to pay ${session.amountSol} SOL`}
                width={256}
                height={256}
                style={{ maxWidth: '100%', height: 'auto', backgroundColor: '#fff' }}
              />
              <Typography variant="caption">
                Scan with a Solana wallet {session.lamports === 0 ? 'to choose an amount' : `to pay ${session.amountSol} SOL`}.
              </Typography>
            </Box>
          )}
          <Button
            component="a"
            href={session.paymentUri}
            target="_blank"
            rel="noreferrer"
            size="small"
            sx={{ mt: 1, alignSelf: 'flex-start' }}
          >
            Open wallet
          </Button>
          <Button size="small" onClick={() => void cancel()} disabled={busy} sx={{ mt: 1, ml: 1 }}>
            Cancel listener
          </Button>
        </Alert>
      )}
      {qrError && <Alert severity="error">{qrError}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      {paymentNotice && <Alert severity={paymentNotice.severity}>{paymentNotice.text}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}
      <Typography variant="caption" color="text.secondary">
        Purchase sessions require the exact amount and one-time memo. Memo-less payments use the confirmed amount and require exactly one active listen-only session. Never use your API key as a memo.
      </Typography>
    </Box>
  );
}

export default CreditsPanel;
