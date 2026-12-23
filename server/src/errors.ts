import type { QuotaView } from './quota';

export class InvalidApiKeyError extends Error {
  constructor() {
    super('Invalid or missing API key');
    this.name = 'InvalidApiKeyError';
  }
}

export class QuotaExceededError extends Error {
  constructor(public readonly quota: QuotaView) {
    super('Daily quiz quota reached');
    this.name = 'QuotaExceededError';
  }
}
