import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openCredits, openPreferences } from './ai-launcher';

const create = vi.fn();
const getURL = vi.fn((path: string) => `chrome-extension://test/${path}`);

beforeEach(() => {
  create.mockReset();
  getURL.mockClear();
  vi.stubGlobal('chrome', {
    runtime: { getURL },
    tabs: { create },
  });
});

describe('extension section launcher', () => {
  it('opens the preferences section', async () => {
    await openPreferences();
    expect(getURL).toHaveBeenCalledWith('options/index.html#preferences');
    expect(create).toHaveBeenCalledWith({ url: 'chrome-extension://test/options/index.html#preferences' });
  });

  it('opens the SOL credits section directly', async () => {
    await openCredits();
    expect(getURL).toHaveBeenCalledWith('options/index.html#credits');
    expect(create).toHaveBeenCalledWith({ url: 'chrome-extension://test/options/index.html#credits' });
  });
});
