import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_WATCHLIST_CHANNELS,
  WatchlistLimitError,
  addChannelToWatchlist,
  getWatchlist,
  removeChannelFromWatchlist,
  type WatchlistChannel,
} from './WatchlistService';

const stored: Record<string, unknown> = {};
const get = vi.fn(async (key: string) => ({ [key]: stored[key] }));
const set = vi.fn(async (values: Record<string, unknown>) => {
  Object.assign(stored, values);
});

const channel = (number: number): WatchlistChannel => ({
  id: `@channel${number}`,
  name: `Channel ${number}`,
  url: `https://www.youtube.com/@channel${number}`,
});

beforeEach(() => {
  Object.keys(stored).forEach((key) => delete stored[key]);
  get.mockClear();
  set.mockClear();
  vi.stubGlobal('chrome', {
    storage: {
      local: { get, set },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('WatchlistService', () => {
  it('starts empty when no channels have been stored', async () => {
    await expect(getWatchlist()).resolves.toEqual([]);
  });

  it('adds a channel once and removes it by id', async () => {
    const item = channel(1);
    await addChannelToWatchlist(item);
    await addChannelToWatchlist({ ...item, name: 'A different name' });
    expect(await getWatchlist()).toEqual([item]);

    await expect(removeChannelFromWatchlist(item.id)).resolves.toEqual([]);
    expect(set).toHaveBeenCalledTimes(2);
  });

  it('allows ten guest channels but rejects the eleventh', async () => {
    for (let index = 0; index < MAX_WATCHLIST_CHANNELS; index += 1) {
      await addChannelToWatchlist(channel(index));
    }
    const writesBeforeRejectedAdd = set.mock.calls.length;

    await expect(addChannelToWatchlist(channel(10))).rejects.toBeInstanceOf(WatchlistLimitError);
    expect(await getWatchlist()).toHaveLength(MAX_WATCHLIST_CHANNELS);
    expect(set).toHaveBeenCalledTimes(writesBeforeRejectedAdd);
  });
});
