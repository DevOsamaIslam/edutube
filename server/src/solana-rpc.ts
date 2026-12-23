import type { SolanaTransaction } from './payments';

export interface SignatureInfo {
  signature: string;
  slot: number;
  err: unknown;
  blockTime?: number | null;
}

export class SolanaRpcError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SolanaRpcError';
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Minimal JSON-RPC client; payment verification never trusts extension input. */
export class SolanaRpcClient {
  private nextId = 1;

  constructor(
    private readonly url: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async request<T>(method: string, params: unknown[]): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: this.nextId++, method, params }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new SolanaRpcError(`Solana RPC unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok || !isObject(payload)) {
      throw new SolanaRpcError(`Solana RPC returned HTTP ${response.status}`);
    }
    if (payload.error) {
      const message = isObject(payload.error) && typeof payload.error.message === 'string'
        ? payload.error.message
        : 'unknown RPC error';
      throw new SolanaRpcError(`Solana RPC error: ${message}`);
    }
    if (!('result' in payload)) throw new SolanaRpcError('Solana RPC response has no result');
    return payload.result as T;
  }

  async getSlot(): Promise<number> {
    const result = await this.request<unknown>('getSlot', [{ commitment: 'finalized' }]);
    if (typeof result !== 'number' || !Number.isSafeInteger(result) || result < 0) {
      throw new SolanaRpcError('Solana RPC returned an invalid slot');
    }
    return result;
  }

  async getSignaturesForAddress(address: string, limit = 100, before?: string): Promise<SignatureInfo[]> {
    const result = await this.request<unknown>('getSignaturesForAddress', [address, {
      limit,
      commitment: 'finalized',
      ...(before ? { before } : {}),
    }]);
    if (!Array.isArray(result)) throw new SolanaRpcError('Solana RPC returned invalid signatures');
    return result.flatMap((entry): SignatureInfo[] => {
      if (!isObject(entry) || typeof entry.signature !== 'string' ||
          typeof entry.slot !== 'number' || !Number.isSafeInteger(entry.slot) || !('err' in entry)) {
        return [];
      }
      return [{
        signature: entry.signature,
        slot: entry.slot,
        err: entry.err,
        blockTime: typeof entry.blockTime === 'number' ? entry.blockTime : null,
      }];
    });
  }

  async getTransaction(signature: string): Promise<SolanaTransaction | null> {
    const result = await this.request<unknown>('getTransaction', [signature, {
      encoding: 'jsonParsed',
      commitment: 'finalized',
      maxSupportedTransactionVersion: 0,
    }]);
    if (result === null) return null;
    if (!isObject(result) || typeof result.slot !== 'number') {
      throw new SolanaRpcError('Solana RPC returned an invalid transaction');
    }
    return result as unknown as SolanaTransaction;
  }
}
