import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openSettings } from './ai-launcher';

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
  it('opens the settings section', async () => {
    await openSettings();
    expect(getURL).toHaveBeenCalledWith('options/index.html#settings');
    expect(create).toHaveBeenCalledWith({ url: 'chrome-extension://test/options/index.html#settings' });
  });
});
