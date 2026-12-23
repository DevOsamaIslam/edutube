import { describe, expect, it } from 'vitest';
import { nextUtcMidnight, quotaView, utcDay } from './quota';

describe('UTC daily quota', () => {
  it('uses the UTC calendar day rather than the server timezone', () => {
    const date = new Date('2026-12-22T23:59:59.999Z');
    expect(utcDay(date)).toBe('2026-12-22');
    expect(nextUtcMidnight(date).toISOString()).toBe('2026-12-23T00:00:00.000Z');
  });

  it('rolls over at midnight and reports the remaining quota', () => {
    const date = new Date('2026-12-23T00:00:00.000Z');
    expect(utcDay(date)).toBe('2026-12-23');
    expect(nextUtcMidnight(date).toISOString()).toBe('2026-12-24T00:00:00.000Z');
    expect(quotaView({ quota: 7, quotaResetAt: nextUtcMidnight(date) })).toEqual({
      remaining: 7,
      limit: 10,
      resetAt: '2026-12-24T00:00:00.000Z',
    });
  });
});
