export const DAILY_QUOTA = 10;

/** The quota day is always UTC, including when the server is in another timezone. */
export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function nextUtcMidnight(date = new Date()): Date {
  const midnight = new Date(`${utcDay(date)}T00:00:00.000Z`);
  midnight.setUTCDate(midnight.getUTCDate() + 1);
  return midnight;
}

export interface QuotaView {
  remaining: number;
  limit: number;
  resetAt: string;
  credits?: number;
}

export function quotaView(user: {
  quota: number;
  credits?: number;
  quotaResetAt?: Date;
}): QuotaView {
  const view: QuotaView = {
    remaining: Math.max(0, user.quota),
    limit: DAILY_QUOTA,
    resetAt: (user.quotaResetAt ?? nextUtcMidnight()).toISOString(),
  };
  // Keep the original quota shape for legacy callers; new users include credits.
  if (user.credits !== undefined) view.credits = Math.max(0, user.credits);
  return view;
}
