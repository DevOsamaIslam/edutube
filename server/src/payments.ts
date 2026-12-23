export const LAMPORTS_PER_SOL = 1_000_000_000;
export const CREDITS_PER_SOL = 1_000;
export const LAMPORTS_PER_CREDIT = LAMPORTS_PER_SOL / CREDITS_PER_SOL;
export const MAX_PAYMENT_CREDITS = 1_000_000;

export interface SolanaInstruction {
  program?: string;
  programId?: string;
  parsed?: unknown;
  /** Base58 data on partially decoded instructions. */
  data?: string;
}

export interface SolanaTransaction {
  slot: number;
  blockTime?: number | null;
  meta?: {
    err?: unknown;
    innerInstructions?: Array<{ instructions?: SolanaInstruction[] }>;
  } | null;
  transaction?: {
    signatures?: string[];
    message?: {
      instructions?: SolanaInstruction[];
    };
  };
}

export interface ParsedSolanaPayment {
  recipient: string;
  lamports: number;
  memo?: string;
  memoPresent: boolean;
  memoParseFailed: boolean;
}

export interface PaymentAttributionSession {
  apiKey: string;
  memoToken: string;
  recipient: string;
  lamports: number;
  sinceSlot: number;
  expiresAt: Date;
  cancelledAt?: Date;
  status: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function instructionsOf(transaction: SolanaTransaction): SolanaInstruction[] {
  const instructions = [...(transaction.transaction?.message?.instructions ?? [])];
  for (const group of transaction.meta?.innerInstructions ?? []) {
    instructions.push(...(group.instructions ?? []));
  }
  return instructions;
}

function transferLamports(instruction: SolanaInstruction, recipient: string): number | null {
  if (!isObject(instruction.parsed)) return null;
  const parsed = instruction.parsed;
  if (parsed.type !== 'transfer' || !isObject(parsed.info)) return null;
  if (instruction.programId !== '11111111111111111111111111111111' ||
      (instruction.program !== undefined && instruction.program !== 'system') ||
      parsed.info.destination !== recipient || typeof parsed.info.source !== 'string' ||
      parsed.info.source === recipient) return null;
  const lamports = parsed.info.lamports;
  return typeof lamports === 'number' && Number.isSafeInteger(lamports) && lamports >= 0
    ? lamports
    : null;
}

function isMemoInstruction(instruction: SolanaInstruction): boolean {
  if (instruction.program === 'spl-memo' || instruction.programId?.startsWith('Memo')) return true;
  return isObject(instruction.parsed) && instruction.parsed.type === 'memo';
}

function decodeBase58(value: string): Buffer {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let decoded = 0n;
  for (const character of value) {
    const digit = alphabet.indexOf(character);
    if (digit < 0) throw new Error('Invalid base58 memo');
    decoded = decoded * 58n + BigInt(digit);
  }
  let hex = decoded.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const bytes = decoded === 0n ? [] : Array.from(Buffer.from(hex, 'hex'));
  const leadingZeroes = value.match(/^1*/)?.[0].length ?? 0;
  return Buffer.from([...Array<number>(leadingZeroes).fill(0), ...bytes]);
}

function memoText(instruction: SolanaInstruction): string | undefined {
  const parsed = instruction.parsed;
  if (typeof parsed === 'string') return parsed;
  if (isObject(parsed)) {
    if (typeof parsed.message === 'string') return parsed.message;
    if (typeof parsed.memo === 'string') return parsed.memo;
  }
  if (typeof instruction.data === 'string') {
    try {
      return decodeBase58(instruction.data).toString('utf8');
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** Parse only finalized, successful native-SOL transfers and their memo instructions. */
export function parseSolanaPayment(
  transaction: SolanaTransaction,
  recipient: string,
): ParsedSolanaPayment | null {
  if (!transaction.meta || transaction.meta.err !== null) return null;
  let lamports = 0;
  let memo: string | undefined;
  let memoPresent = false;
  let memoParseFailed = false;

  for (const instruction of instructionsOf(transaction)) {
    const transferred = transferLamports(instruction, recipient);
    if (transferred !== null) lamports += transferred;
    if (!isMemoInstruction(instruction)) continue;
    memoPresent = true;
    const text = memoText(instruction);
    if (text === undefined || text.length > 1_024 || (memo !== undefined && memo !== text)) {
      memoParseFailed = true;
    } else {
      memo = text;
    }
  }
  if (!Number.isSafeInteger(lamports)) return null;
  return { recipient, lamports, memo, memoPresent, memoParseFailed };
}

/**
 * Attribute a payment to an authenticated session. A memo must identify one
 * session; without a memo, exactly one eligible session must be listening.
 */
export function eligiblePaymentSessions<T extends PaymentAttributionSession>(
  payment: ParsedSolanaPayment,
  slot: number,
  sessions: T[],
  now = new Date(),
): T[] {
  if (payment.memoParseFailed || !Number.isSafeInteger(slot)) return [];
  return sessions.filter((session) => {
    const statusAllowsPayment = session.status === 'open' || session.status === 'expired' ||
      (session.status === 'cancelled' && session.cancelledAt !== undefined);
    const beforeCancellation = session.status !== 'cancelled' ||
      (session.cancelledAt?.getTime() ?? -Infinity) >= now.getTime();
    return statusAllowsPayment && beforeCancellation &&
      session.recipient === payment.recipient &&
      session.expiresAt.getTime() > now.getTime() && slot > session.sinceSlot;
  });
}

export function lamportsForCredits(credits: number): number {
  if (!Number.isSafeInteger(credits) || credits < 1 || credits > MAX_PAYMENT_CREDITS) {
    throw new Error(`Credits must be an integer from 1 to ${MAX_PAYMENT_CREDITS}`);
  }
  return credits * LAMPORTS_PER_CREDIT;
}

export function creditsForLamports(lamports: number): number {
  if (!Number.isSafeInteger(lamports) || lamports < LAMPORTS_PER_CREDIT) return 0;
  const credits = Math.floor(lamports / LAMPORTS_PER_CREDIT);
  return Number.isSafeInteger(credits) ? credits : 0;
}

export function formatSolAmount(lamports: number): string {
  if (!Number.isSafeInteger(lamports) || lamports < 0) throw new Error('Invalid lamports');
  const whole = Math.floor(lamports / LAMPORTS_PER_SOL);
  const fraction = String(lamports % LAMPORTS_PER_SOL).padStart(9, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}
