import { z } from 'zod';

export const MAX_WATCHLIST_CHANNELS = 10;
export const WATCHLIST_STORAGE_KEY = 'edutube_watchlist';

export const WatchlistChannelSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  url: z.string().url(),
});

export type WatchlistChannel = z.infer<typeof WatchlistChannelSchema>;

export class WatchlistLimitError extends Error {
  constructor() {
    super(`You can add up to ${MAX_WATCHLIST_CHANNELS} channels as a guest.`);
    this.name = 'WatchlistLimitError';
  }
}

function normalizeChannels(value: unknown): WatchlistChannel[] {
  if (!Array.isArray(value)) return [];
  const channels: WatchlistChannel[] = [];
  const ids = new Set<string>();

  for (const candidate of value) {
    const parsed = WatchlistChannelSchema.safeParse(candidate);
    if (!parsed.success || ids.has(parsed.data.id)) continue;
    ids.add(parsed.data.id);
    channels.push(parsed.data);
    if (channels.length === MAX_WATCHLIST_CHANNELS) break;
  }
  return channels;
}

/** The watchlist is intentionally empty until the user adds a channel. */
export async function getWatchlist(): Promise<WatchlistChannel[]> {
  try {
    const stored = await chrome.storage.local.get(WATCHLIST_STORAGE_KEY);
    return normalizeChannels(stored[WATCHLIST_STORAGE_KEY]);
  } catch {
    return [];
  }
}

export async function addChannelToWatchlist(
  channel: WatchlistChannel,
): Promise<WatchlistChannel[]> {
  const parsed = WatchlistChannelSchema.parse(channel);
  const channels = await getWatchlist();
  if (channels.some((item) => item.id === parsed.id)) return channels;
  if (channels.length >= MAX_WATCHLIST_CHANNELS) throw new WatchlistLimitError();

  const next = [...channels, parsed];
  await chrome.storage.local.set({ [WATCHLIST_STORAGE_KEY]: next });
  return next;
}

export async function removeChannelFromWatchlist(
  id: string,
): Promise<WatchlistChannel[]> {
  const channels = await getWatchlist();
  const next = channels.filter((channel) => channel.id !== id);
  await chrome.storage.local.set({ [WATCHLIST_STORAGE_KEY]: next });
  return next;
}

export function isChannelInWatchlist(
  channels: WatchlistChannel[],
  channel: WatchlistChannel | null,
): boolean {
  return channel !== null && channels.some((item) => item.id === channel.id);
}

export function subscribeToWatchlist(
  callback: (channels: WatchlistChannel[]) => void,
): () => void {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return () => {};

  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local' || !changes[WATCHLIST_STORAGE_KEY]) return;
    callback(normalizeChannels(changes[WATCHLIST_STORAGE_KEY].newValue));
  };

  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
